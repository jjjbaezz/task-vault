const http = require("node:http");
const fsSync = require("node:fs");
const fs = require("node:fs/promises");
const path = require("node:path");
const { exec } = require("node:child_process");
const {
  createBackup,
  ensureStore,
  normalizeTask,
  normalizeVaultEntry,
  readData,
  writeDataAtomic
} = require("./lib/store");
const {
  analyzeIssueChangelog,
  buildBoardColumnMap,
  buildSprintMetricsPayload,
  setColumnStageOverrides
} = require("./lib/jira-metrics");
const {
  JIRA_ENV_KEYS,
  normalizeJiraConfig,
  normalizeSettings,
  writeEnvFile
} = require("./lib/settings");

const ENV_PATH = process.env.ENV_FILE || path.join(__dirname, ".env.local");

function loadLocalEnvFile() {
  const envPath = ENV_PATH;
  if (!fsSync.existsSync(envPath)) return;
  const content = fsSync.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const normalized = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eq = normalized.indexOf("=");
    if (eq <= 0) continue;
    const key = normalized.slice(0, eq).trim();
    if (!key || process.env[key] !== undefined) continue;
    let value = normalized.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

loadLocalEnvFile();

const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT || 4545);
const ROOT = __dirname;
const CLIENT_DIST_DIR = path.join(ROOT, "client", "dist");
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, "data");

// Mutable: se actualiza desde Configuración sin reiniciar el servidor.
const jiraConfig = {
  baseUrl: (process.env.JIRA_BASE_URL || "").replace(/\/+$/, ""),
  email: process.env.JIRA_EMAIL || "",
  apiToken: process.env.JIRA_API_TOKEN || "",
  boardId: process.env.JIRA_BOARD_ID || ""
};

let store;
let data;
let writesSinceBackup = 0;
let jiraStoryPointsFieldId = null;
let jiraStoryPointsFieldResolved = false;
let jiraMyselfCache = null;
let jiraBoardColumnMapCache = null;
let jiraMetricsCache = { expiresAt: 0, payload: null };

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2"
};

function jsonResponse(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function notFound(res) {
  jsonResponse(res, 404, { error: "Not found" });
}

function isAllowedHeaders(req) {
  const allowedHosts = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
  const host = (req.headers.host || "").toLowerCase();
  if (!allowedHosts.has(host)) {
    return false;
  }
  const origin = req.headers.origin;
  if (!origin) {
    return true;
  }
  return (
    origin === `http://127.0.0.1:${PORT}` || origin === `http://localhost:${PORT}`
  );
}

async function parseBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 2 * 1024 * 1024) {
      throw new Error("Payload too large");
    }
    chunks.push(chunk);
  }
  if (!chunks.length) {
    return {};
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return JSON.parse(raw);
}

function backupKeep() {
  return data?.settings?.backups?.keep ?? 30;
}

async function persistData() {
  await writeDataAtomic(store.dataPath, data);
  writesSinceBackup += 1;
  if (writesSinceBackup >= (data.settings?.backups?.everyNChanges ?? 15)) {
    await createBackup(store.dataPath, store.backupsDir, backupKeep());
    writesSinceBackup = 0;
  }
}

function applySettings(settings) {
  setColumnStageOverrides(settings.metrics.columnStages);
}

function resetJiraCaches({ connection = false } = {}) {
  jiraBoardColumnMapCache = null;
  jiraMetricsCache = { expiresAt: 0, payload: null };
  if (connection) {
    jiraStoryPointsFieldId = null;
    jiraStoryPointsFieldResolved = false;
    jiraMyselfCache = null;
  }
}

function publicJiraConfig() {
  return {
    baseUrl: jiraConfig.baseUrl,
    email: jiraConfig.email,
    boardId: jiraConfig.boardId,
    hasToken: Boolean(jiraConfig.apiToken),
    configured: !getJiraConfigError()
  };
}

function tagsIndex(source) {
  const set = new Set();
  source.tasks.forEach((item) => item.tags.forEach((tag) => set.add(tag)));
  source.vault.forEach((item) => item.tags.forEach((tag) => set.add(tag)));
  return [...set].sort((a, b) => a.localeCompare(b));
}

function getJiraConfigError() {
  if (!jiraConfig.baseUrl || !jiraConfig.email || !jiraConfig.apiToken || !jiraConfig.boardId) {
    return "Falta configurar Jira. Ve a Configuración → Conexión con Jira.";
  }
  return null;
}

async function jiraRequest(pathname, config = jiraConfig) {
  const auth = Buffer.from(`${config.email}:${config.apiToken}`).toString("base64");
  const response = await fetch(`${config.baseUrl}${pathname}`, {
    headers: {
      Accept: "application/json",
      Authorization: `Basic ${auth}`
    }
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Jira request failed (${response.status}): ${body.slice(0, 200)}`);
  }
  return response.json();
}

function getJiraBrowseUrl(issueKey) {
  if (!jiraConfig.baseUrl || !issueKey) return null;
  return `${jiraConfig.baseUrl.replace(/\/+$/, "")}/browse/${encodeURIComponent(issueKey)}`;
}

function mapJiraIssue(issue, storyPointsFieldId = null) {
  const fields = issue.fields || {};
  return {
    key: issue.key,
    summary: fields.summary || "",
    status: fields.status?.name || "",
    statusId: fields.status?.id || null,
    issueType: fields.issuetype?.name || "",
    assignee: fields.assignee?.displayName || "Sin asignar",
    assigneeAccountId: fields.assignee?.accountId || null,
    priority: fields.priority?.name || "",
    storyPoints: storyPointsFieldId ? fields[storyPointsFieldId] ?? null : null,
    created: fields.created || null,
    updated: fields.updated || null,
    browseUrl: getJiraBrowseUrl(issue.key),
    changelogHistories: issue.changelog?.histories || []
  };
}

async function resolveBoardColumnMap() {
  if (jiraBoardColumnMapCache) return jiraBoardColumnMapCache;
  try {
    const [config, statuses] = await Promise.all([
      jiraRequest(`/rest/agile/1.0/board/${encodeURIComponent(jiraConfig.boardId)}/configuration`),
      jiraRequest("/rest/api/3/status")
    ]);
    jiraBoardColumnMapCache = buildBoardColumnMap(
      config?.columnConfig?.columns || [],
      statuses || []
    );
  } catch {
    jiraBoardColumnMapCache = buildBoardColumnMap([], []);
  }
  return jiraBoardColumnMapCache;
}

async function resolveJiraMyself() {
  if (jiraMyselfCache) return jiraMyselfCache;
  try {
    const profile = await jiraRequest("/rest/api/3/myself");
    jiraMyselfCache = {
      accountId: profile.accountId || null,
      displayName: profile.displayName || null,
      emailAddress: profile.emailAddress || jiraConfig.email || null
    };
  } catch {
    jiraMyselfCache = null;
  }
  return jiraMyselfCache;
}

async function fetchBoardSprints(states = "active,closed") {
  const all = [];
  let startAt = 0;
  const maxResults = 50;
  for (let page = 0; page < 10; page += 1) {
    const res = await jiraRequest(
      `/rest/agile/1.0/board/${encodeURIComponent(jiraConfig.boardId)}/sprint?state=${encodeURIComponent(
        states
      )}&startAt=${startAt}&maxResults=${maxResults}`
    );
    const values = res.values || [];
    all.push(...values);
    if (res.isLast || values.length < maxResults) break;
    startAt += values.length;
  }
  return all;
}

async function fetchSprintIssues(sprintId, storyPointsFieldId, options = {}) {
  const { includeChangelog = false, boardColumnMap = null } = options;
  const sprintFields = [
    "summary",
    "status",
    "assignee",
    "priority",
    "issuetype",
    "created",
    "updated",
    storyPointsFieldId
  ]
    .filter(Boolean)
    .join(",");

  const all = [];
  let startAt = 0;
  const maxResults = 100;
  const expandParam = includeChangelog ? "&expand=changelog" : "";
  for (let page = 0; page < 5; page += 1) {
    const payload = await jiraRequest(
      `/rest/agile/1.0/board/${encodeURIComponent(jiraConfig.boardId)}/sprint/${encodeURIComponent(
        sprintId
      )}/issue?startAt=${startAt}&maxResults=${maxResults}${expandParam}&fields=${encodeURIComponent(sprintFields)}`
    );
    const issues = payload.issues || [];
    for (const raw of issues) {
      const mapped = mapJiraIssue(raw, storyPointsFieldId);
      if (includeChangelog) {
        all.push(analyzeIssueChangelog(mapped, { boardColumnMap }));
      } else {
        delete mapped.changelogHistories;
        all.push(mapped);
      }
    }
    if (startAt + issues.length >= (payload.total || issues.length) || !issues.length) {
      break;
    }
    startAt += issues.length;
  }
  return all;
}

function getStaticRoot() {
  if (fsSync.existsSync(path.join(CLIENT_DIST_DIR, "index.html"))) {
    return CLIENT_DIST_DIR;
  }
  return PUBLIC_DIR;
}

async function resolveStoryPointsFieldId() {
  if (jiraStoryPointsFieldResolved) {
    return jiraStoryPointsFieldId;
  }
  jiraStoryPointsFieldResolved = true;
  try {
    const fields = await jiraRequest("/rest/api/3/field");
    const matches = (fields || []).filter((field) => {
      if (!field?.id?.startsWith("customfield_")) return false;
      const name = (field.name || "").toLowerCase();
      const key = (field.key || "").toLowerCase();
      return (
        name === "story points" ||
        name === "story point estimate" ||
        key.includes("story.points") ||
        key.includes("story-point")
      );
    });
    jiraStoryPointsFieldId = matches[0]?.id || null;
  } catch {
    jiraStoryPointsFieldId = null;
  }
  return jiraStoryPointsFieldId;
}

async function serveStatic(req, res, pathname) {
  const staticRoot = getStaticRoot();
  const route = pathname === "/" ? "/index.html" : pathname;
  const target = path.normalize(path.join(staticRoot, route));
  if (!target.startsWith(staticRoot)) {
    return notFound(res);
  }
  try {
    const body = await fs.readFile(target);
    const ext = path.extname(target);
    const type = MIME_TYPES[ext] || "application/octet-stream";
    res.writeHead(200, {
      "Cache-Control": "no-store",
      "Content-Type": type
    });
    res.end(body);
  } catch {
    if (!path.extname(pathname)) {
      try {
        const indexBody = await fs.readFile(path.join(staticRoot, "index.html"));
        res.writeHead(200, {
          "Cache-Control": "no-store",
          "Content-Type": "text/html; charset=utf-8"
        });
        return res.end(indexBody);
      } catch {}
    }
    notFound(res);
  }
}

async function handleApi(req, res, pathname, searchParams) {
  if (req.method === "GET" && pathname === "/api/data") {
    return jsonResponse(res, 200, { ...data, tags: tagsIndex(data) });
  }

  if (req.method === "GET" && pathname === "/api/export") {
    const payload = JSON.stringify(data, null, 2);
    res.writeHead(200, {
      "Content-Disposition": `attachment; filename="task-vault-export-${Date.now()}.json"`,
      "Content-Type": "application/json; charset=utf-8"
    });
    return res.end(payload);
  }

  if (req.method === "POST" && pathname === "/api/import") {
    try {
      const body = await parseBody(req);
      const incoming = body.data ?? body;
      if (!incoming || !Array.isArray(incoming.tasks) || !Array.isArray(incoming.vault)) {
        return jsonResponse(res, 400, { error: "Invalid import file format" });
      }

      // Validar todo antes de tocar el respaldo o los datos vivos
      const tasks = incoming.tasks.map((item) => normalizeTask(item));
      const vault = incoming.vault.map((item) => normalizeVaultEntry(item));
      const settings = incoming.settings
        ? normalizeSettings(incoming.settings, data.settings)
        : data.settings;

      await createBackup(store.dataPath, store.backupsDir, backupKeep());
      data = { version: 1, tasks, vault, settings };
      applySettings(settings);
      resetJiraCaches();
      await persistData();
      return jsonResponse(res, 200, { ok: true });
    } catch (error) {
      return jsonResponse(res, 400, { error: error.message });
    }
  }

  if (pathname === "/api/settings") {
    if (req.method === "GET") {
      return jsonResponse(res, 200, { settings: data.settings, jira: publicJiraConfig() });
    }
    if (req.method === "PUT") {
      try {
        const body = await parseBody(req);
        const settings = normalizeSettings(body, data.settings);
        data.settings = settings;
        applySettings(settings);
        resetJiraCaches();
        await persistData();
        return jsonResponse(res, 200, { settings, jira: publicJiraConfig() });
      } catch (error) {
        return jsonResponse(res, 400, { error: error.message });
      }
    }
  }

  if (req.method === "PUT" && pathname === "/api/settings/jira") {
    try {
      const body = await parseBody(req);
      const next = normalizeJiraConfig(body, jiraConfig);
      await writeEnvFile(ENV_PATH, {
        [JIRA_ENV_KEYS.baseUrl]: next.baseUrl,
        [JIRA_ENV_KEYS.email]: next.email,
        [JIRA_ENV_KEYS.apiToken]: next.apiToken,
        [JIRA_ENV_KEYS.boardId]: next.boardId
      });
      Object.assign(jiraConfig, next);
      resetJiraCaches({ connection: true });
      return jsonResponse(res, 200, { jira: publicJiraConfig() });
    } catch (error) {
      return jsonResponse(res, 400, { error: error.message });
    }
  }

  if (req.method === "POST" && pathname === "/api/settings/jira/test") {
    let candidate;
    try {
      candidate = normalizeJiraConfig(await parseBody(req), jiraConfig);
    } catch (error) {
      return jsonResponse(res, 400, { ok: false, error: error.message });
    }
    if (!candidate.baseUrl || !candidate.email || !candidate.apiToken) {
      return jsonResponse(res, 400, { ok: false, error: "Completa URL, correo y token para probar." });
    }
    try {
      const profile = await jiraRequest("/rest/api/3/myself", candidate);
      let board = null;
      if (candidate.boardId) {
        try {
          const info = await jiraRequest(
            `/rest/agile/1.0/board/${encodeURIComponent(candidate.boardId)}`,
            candidate
          );
          board = { id: info.id, name: info.name, type: info.type };
        } catch (error) {
          return jsonResponse(res, 200, {
            ok: false,
            user: profile.displayName || null,
            error: `Credenciales válidas, pero no se encontró el tablero ${candidate.boardId}.`
          });
        }
      }
      return jsonResponse(res, 200, { ok: true, user: profile.displayName || null, board });
    } catch (error) {
      return jsonResponse(res, 200, { ok: false, error: error.message });
    }
  }

  if (req.method === "GET" && pathname === "/api/jira/board-columns") {
    const configError = getJiraConfigError();
    if (configError) {
      return jsonResponse(res, 400, { error: configError });
    }
    try {
      const [config, statuses] = await Promise.all([
        jiraRequest(`/rest/agile/1.0/board/${encodeURIComponent(jiraConfig.boardId)}/configuration`),
        jiraRequest("/rest/api/3/status")
      ]);
      const map = buildBoardColumnMap(config?.columnConfig?.columns || [], statuses || []);
      return jsonResponse(res, 200, { columns: map.columns });
    } catch (error) {
      return jsonResponse(res, 502, { error: error.message });
    }
  }

  if (req.method === "GET" && pathname === "/api/jira/sprints") {
    const configError = getJiraConfigError();
    if (configError) {
      return jsonResponse(res, 400, { error: configError });
    }
    try {
      const sprints = await fetchBoardSprints("active,closed,future");
      const sorted = [...sprints]
        .sort((a, b) => {
          const rank = { active: 0, future: 1, closed: 2 };
          const ra = rank[a.state] ?? 3;
          const rb = rank[b.state] ?? 3;
          if (ra !== rb) return ra - rb;
          return String(b.startDate || b.id).localeCompare(String(a.startDate || a.id));
        })
        .map((s) => ({
          id: s.id,
          name: s.name,
          state: s.state,
          startDate: s.startDate || null,
          endDate: s.endDate || null
        }));
      return jsonResponse(res, 200, { sprints: sorted });
    } catch (error) {
      return jsonResponse(res, 502, { error: error.message });
    }
  }

  if (req.method === "GET" && pathname === "/api/jira/sprint") {
    const configError = getJiraConfigError();
    if (configError) {
      return jsonResponse(res, 400, { error: configError });
    }
    try {
      const [storyPointsFieldId, myself] = await Promise.all([
        resolveStoryPointsFieldId(),
        resolveJiraMyself()
      ]);
      const requestedSprintId = searchParams?.get("sprintId");
      let sprint = null;

      if (requestedSprintId) {
        const allSprints = await fetchBoardSprints("active,closed,future");
        sprint = allSprints.find((s) => String(s.id) === String(requestedSprintId)) || null;
      } else {
        const activeSprints = await jiraRequest(
          `/rest/agile/1.0/board/${encodeURIComponent(jiraConfig.boardId)}/sprint?state=active`
        );
        sprint = activeSprints.values?.[0] || null;
      }

      if (!sprint) {
        return jsonResponse(res, 200, { sprint: null, issues: [], user: myself });
      }
      const issues = await fetchSprintIssues(sprint.id, storyPointsFieldId);
      return jsonResponse(res, 200, {
        sprint: {
          id: sprint.id,
          name: sprint.name,
          state: sprint.state,
          startDate: sprint.startDate || null,
          endDate: sprint.endDate || null
        },
        user: myself,
        issues
      });
    } catch (error) {
      return jsonResponse(res, 502, { error: error.message });
    }
  }

  if (req.method === "GET" && pathname === "/api/jira/metrics") {
    const configError = getJiraConfigError();
    if (configError) {
      return jsonResponse(res, 400, { error: configError });
    }
    const forceRefresh = searchParams?.get("refresh") === "1";
    const now = Date.now();
    if (!forceRefresh && jiraMetricsCache.payload && jiraMetricsCache.expiresAt > now) {
      return jsonResponse(res, 200, jiraMetricsCache.payload);
    }
    try {
      const [storyPointsFieldId, myself, boardColumnMap, allSprints] = await Promise.all([
        resolveStoryPointsFieldId(),
        resolveJiraMyself(),
        resolveBoardColumnMap(),
        fetchBoardSprints("active,closed")
      ]);

      const closed = allSprints
        .filter((s) => s.state === "closed")
        .sort((a, b) =>
          String(a.endDate || a.startDate || a.id).localeCompare(
            String(b.endDate || b.startDate || b.id)
          )
        )
        .slice(-data.settings.metrics.closedSprints);
      const active = allSprints.filter((s) => s.state === "active");
      const selectedSprints = [...closed, ...active];

      const sprintEntries = await Promise.all(
        selectedSprints.map(async (sprint) => ({
          sprint,
          issues: await fetchSprintIssues(sprint.id, storyPointsFieldId, {
            includeChangelog: true,
            boardColumnMap
          })
        }))
      );

      const payload = buildSprintMetricsPayload({
        user: myself,
        boardColumns: boardColumnMap?.columnNames || [],
        sprintEntries
      });
      jiraMetricsCache = {
        expiresAt: now + data.settings.metrics.cacheMinutes * 60 * 1000,
        payload
      };
      return jsonResponse(res, 200, payload);
    } catch (error) {
      return jsonResponse(res, 502, { error: error.message });
    }
  }

  const jiraIssueMatch = pathname.match(/^\/api\/jira\/issue\/([^/]+)$/);
  if (jiraIssueMatch && req.method === "GET") {
    const configError = getJiraConfigError();
    if (configError) {
      return jsonResponse(res, 400, { error: configError });
    }
    const issueKey = decodeURIComponent(jiraIssueMatch[1]);
    try {
      const storyPointsFieldId = await resolveStoryPointsFieldId();
      const detailFields = [
        "summary",
        "status",
        "assignee",
        "priority",
        "issuetype",
        "description",
        "comment",
        "updated",
        "labels",
        storyPointsFieldId
      ]
        .filter(Boolean)
        .join(",");
      const issue = await jiraRequest(
        `/rest/api/3/issue/${encodeURIComponent(
          issueKey
        )}?fields=${encodeURIComponent(detailFields)}`
      );
      const fields = issue.fields || {};
      return jsonResponse(res, 200, {
        key: issue.key,
        summary: fields.summary || "",
        status: fields.status?.name || "",
        issueType: fields.issuetype?.name || "",
        assignee: fields.assignee?.displayName || "Sin asignar",
        priority: fields.priority?.name || "",
        storyPoints: storyPointsFieldId ? fields[storyPointsFieldId] ?? null : null,
        browseUrl: getJiraBrowseUrl(issue.key),
        labels: fields.labels || [],
        updated: fields.updated || null,
        description: fields.description || null,
        comments:
          fields.comment?.comments?.map((item) => ({
            id: item.id,
            author: item.author?.displayName || "Desconocido",
            created: item.created,
            body: item.body
          })) || []
      });
    } catch (error) {
      return jsonResponse(res, 502, { error: error.message });
    }
  }

  const taskMatch = pathname.match(/^\/api\/tasks(?:\/([^/]+))?$/);
  if (taskMatch) {
    const id = taskMatch[1];
    if (req.method === "POST" && !id) {
      try {
        const body = await parseBody(req);
        const task = normalizeTask(body);
        data.tasks.push(task);
        await persistData();
        return jsonResponse(res, 201, task);
      } catch (error) {
        return jsonResponse(res, 400, { error: error.message });
      }
    }
    if (req.method === "PUT" && id) {
      const idx = data.tasks.findIndex((item) => item.id === id);
      if (idx === -1) {
        return notFound(res);
      }
      try {
        const body = await parseBody(req);
        const task = normalizeTask({ ...data.tasks[idx], ...body }, data.tasks[idx]);
        data.tasks[idx] = task;
        await persistData();
        return jsonResponse(res, 200, task);
      } catch (error) {
        return jsonResponse(res, 400, { error: error.message });
      }
    }
    if (req.method === "DELETE" && id) {
      const idx = data.tasks.findIndex((item) => item.id === id);
      if (idx === -1) {
        return notFound(res);
      }
      data.tasks.splice(idx, 1);
      await persistData();
      return jsonResponse(res, 204, {});
    }
  }

  const vaultMatch = pathname.match(/^\/api\/vault(?:\/([^/]+))?$/);
  if (vaultMatch) {
    const id = vaultMatch[1];
    if (req.method === "POST" && !id) {
      try {
        const body = await parseBody(req);
        const entry = normalizeVaultEntry(body);
        data.vault.push(entry);
        await persistData();
        return jsonResponse(res, 201, entry);
      } catch (error) {
        return jsonResponse(res, 400, { error: error.message });
      }
    }
    if (req.method === "PUT" && id) {
      const idx = data.vault.findIndex((item) => item.id === id);
      if (idx === -1) {
        return notFound(res);
      }
      try {
        const body = await parseBody(req);
        const entry = normalizeVaultEntry({ ...data.vault[idx], ...body }, data.vault[idx]);
        data.vault[idx] = entry;
        await persistData();
        return jsonResponse(res, 200, entry);
      } catch (error) {
        return jsonResponse(res, 400, { error: error.message });
      }
    }
    if (req.method === "DELETE" && id) {
      const idx = data.vault.findIndex((item) => item.id === id);
      if (idx === -1) {
        return notFound(res);
      }
      data.vault.splice(idx, 1);
      await persistData();
      return jsonResponse(res, 204, {});
    }
  }

  notFound(res);
}

function openBrowser(address) {
  const commands = {
    darwin: `open "${address}"`,
    win32: `start "" "${address}"`
  };
  const command = commands[process.platform] || `xdg-open "${address}"`;
  exec(command, () => {});
}

async function startServer() {
  store = await ensureStore(DATA_DIR);
  data = await readData(store.dataPath);
  try {
    data.settings = normalizeSettings(data.settings || {});
  } catch (error) {
    console.warn(`Configuración inválida en data.json, usando valores por defecto: ${error.message}`);
    data.settings = normalizeSettings({});
  }
  applySettings(data.settings);
  await createBackup(store.dataPath, store.backupsDir, backupKeep());

  const server = http.createServer(async (req, res) => {
    if (!isAllowedHeaders(req)) {
      return jsonResponse(res, 403, { error: "Forbidden host/origin" });
    }

    const url = new URL(req.url, `http://${req.headers.host}`);
    const { pathname, searchParams } = url;
    if (pathname.startsWith("/api/")) {
      return handleApi(req, res, pathname, searchParams);
    }
    return serveStatic(req, res, pathname);
  });

  server.listen(PORT, HOST, () => {
    const address = `http://${HOST}:${PORT}`;
    console.log(`Local Task Vault running at ${address}`);
    if (!process.env.NO_OPEN) {
      openBrowser(address);
    }
  });
}

if (require.main === module) {
  startServer().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = {
  DATA_DIR,
  HOST,
  PORT,
  startServer
};
