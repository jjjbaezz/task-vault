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
  matchesUser,
  setColumnStageOverrides
} = require("./lib/jira-metrics");
const {
  JIRA_ENV_KEYS,
  normalizeJiraConfig,
  normalizeSettings,
  writeEnvFile
} = require("./lib/settings");
const { buildJiraDay, buildStandup } = require("./lib/my-day");
const {
  NotificationCenter,
  dueReminders,
  isQuietTime,
  jiraEvents,
  nextOccurrence,
  normalizeReminder,
  taskDueAlerts
} = require("./lib/notifications");
const {
  getAutostart,
  nativeNotificationsSupported,
  sendNativeNotification,
  setAutostart
} = require("./lib/system");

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
let jiraStoryPointsFieldPromise = null;
let jiraMyselfCache = null;
let jiraBoardColumnMapCache = null;
let jiraMetricsCache = { expiresAt: 0, payload: null };
let myDayCache = { expiresAt: 0, payload: null };
let notificationCenter;
const sseClients = new Set();
let jiraNextPollAt = 0;
let jiraPolling = false;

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
  myDayCache = { expiresAt: 0, payload: null };
  if (connection) {
    jiraStoryPointsFieldPromise = null;
    jiraMyselfCache = null;
    // Otra cuenta o tablero: el vigilante de Jira vuelve a empezar sin avisar de lo anterior.
    if (notificationCenter) {
      notificationCenter.state.jira = { lastCheckedAt: null, lastError: null };
      notificationCenter.save().catch(() => {});
    }
    jiraNextPollAt = 0;
  }
}

// ---------- Notificaciones ----------

function appUrl() {
  return `http://${HOST}:${PORT}/`;
}

function sseSend(event, payload) {
  const chunk = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients) {
    client.write(chunk);
  }
}

function notificationsSnapshot() {
  return { items: notificationCenter.list(), unread: notificationCenter.unreadCount() };
}

/**
 * Entrega un lote de notificaciones nuevas: siempre a la campanita (SSE) y, si no son silenciosas,
 * como aviso. Con la app abierta avisa el navegador; sin ninguna pestaña, el sistema operativo.
 * Más de 3 a la vez se agrupan en un solo aviso para no saturar.
 */
async function deliverNotifications(items) {
  const fresh = items.filter(Boolean);
  if (!fresh.length) return;
  await notificationCenter.save();

  const alerting = fresh.filter((item) => !item.silent);
  const grouped = alerting.length > 3;
  for (const item of fresh) {
    sseSend("notification", { notification: item, alert: !item.silent && !grouped });
  }
  if (grouped) {
    sseSend("summary", { count: alerting.length });
  }
  sseSend("unread", { unread: notificationCenter.unreadCount() });

  if (!alerting.length || sseClients.size > 0 || !data.settings.notifications.native) return;
  const single = grouped ? null : alerting;
  const batch = single || [
    { title: `Tienes ${alerting.length} avisos nuevos`, body: "Ábrelos en la campanita de Task Vault.", id: null }
  ];
  for (const item of batch) {
    const result = await sendNativeNotification({
      title: item.title,
      body: item.body,
      url: item.id ? `${appUrl()}?notification=${encodeURIComponent(item.id)}` : appUrl()
    });
    if (!result.ok) {
      console.warn(`No se pudo mostrar la notificación del sistema: ${result.error}`);
    }
  }
}

async function searchMyRecentIssues(windowMinutes) {
  const jql = `assignee = currentUser() AND updated >= -${windowMinutes}m ORDER BY updated DESC`;
  const fields = "summary,status,assignee,issuetype,created,updated";
  const payload = await jiraRequest(
    `/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&maxResults=50&fields=${fields}&expand=changelog`
  );
  return payload.issues || [];
}

/** Revisa Jira desde la última vez y crea avisos de historias devueltas y comentarios. */
async function pollJira(now = new Date()) {
  const config = data.settings.notifications.jira;
  const state = notificationCenter.state.jira;
  // Primera vez: solo se fija el punto de partida, sin avisar de lo que ya pasó.
  if (!state.lastCheckedAt) {
    state.lastCheckedAt = now.toISOString();
    state.lastError = null;
    await notificationCenter.save();
    return [];
  }

  const sinceMs = Date.parse(state.lastCheckedAt) - 60 * 1000; // margen por diferencias de reloj
  const windowMinutes = Math.min(7 * 24 * 60, Math.ceil((now.getTime() - sinceMs) / 60000) + 1);
  const [user, boardColumnMap] = await Promise.all([resolveJiraMyself(), resolveBoardColumnMap()]);
  if (!user) throw new Error("No se pudo identificar tu usuario de Jira");

  const rawIssues = await searchMyRecentIssues(windowMinutes);
  const issues = rawIssues.map((raw) => analyzeIssueChangelog(mapJiraIssue(raw), { boardColumnMap }));

  const commentsByKey = new Map();
  if (config.comments) {
    await Promise.all(
      issues.slice(0, 20).map(async (issue) => {
        const payload = await jiraRequest(
          `/rest/api/3/issue/${encodeURIComponent(issue.key)}/comment?orderBy=-created&maxResults=20`
        );
        commentsByKey.set(issue.key, payload.comments || []);
      })
    );
  }

  const events = jiraEvents({ issues, commentsByKey, user, sinceMs, config });
  state.lastCheckedAt = now.toISOString();
  state.lastError = null;
  const silent = isQuietTime(now, data.settings.notifications.quietHours);
  return events.map((event) => notificationCenter.add(event, { silent, now }));
}

async function schedulerTick() {
  const now = new Date();
  const settings = data.settings.notifications;
  const created = [...notificationCenter.releaseSnoozes(now)];
  let dataChanged = false;

  // Recordatorios propios: suenan aunque sea horario de silencio (los programaste tú).
  for (const { reminder, occurrence, late } of dueReminders(data.reminders, now)) {
    reminder.lastFiredAt = occurrence.toISOString();
    if (!reminder.days.length) reminder.enabled = false;
    dataChanged = true;
    if (late) continue;
    created.push(
      notificationCenter.add(
        {
          type: "reminder",
          dedupeKey: `reminder:${reminder.id}:${occurrence.toISOString()}`,
          title: reminder.title,
          body: reminder.notes || `Recordatorio de las ${reminder.time}`,
          target: { kind: "reminder", id: reminder.id }
        },
        { now }
      )
    );
  }

  const quiet = isQuietTime(now, settings.quietHours);
  for (const alert of taskDueAlerts(data.tasks, now, settings.tasks)) {
    created.push(notificationCenter.add(alert, { silent: quiet, now }));
  }

  if (dataChanged) await persistData();
  await deliverNotifications(created);

  if (settings.jira.enabled && !getJiraConfigError() && !jiraPolling && now.getTime() >= jiraNextPollAt) {
    jiraPolling = true;
    jiraNextPollAt = now.getTime() + settings.jira.pollMinutes * 60 * 1000;
    pollJira(now)
      .then(deliverNotifications)
      .catch(async (error) => {
        notificationCenter.state.jira.lastError = error.message.slice(0, 300);
        await notificationCenter.save().catch(() => {});
        console.warn(`Aviso de Jira: ${error.message}`);
      })
      .finally(() => {
        jiraPolling = false;
      });
  }
}

function startScheduler() {
  const tick = () =>
    schedulerTick().catch((error) => console.warn(`Error en el programador de avisos: ${error.message}`));
  setTimeout(tick, 3000);
  setInterval(tick, 30 * 1000).unref();
  // Mantiene viva la conexión SSE a través de proxies y antivirus.
  setInterval(() => {
    for (const client of sseClients) client.write(": ping\n\n");
  }, 25 * 1000).unref();
}

function reminderView(reminder, now = new Date()) {
  const next = nextOccurrence(reminder, now);
  return { ...reminder, nextAt: next ? next.toISOString() : null };
}

function normalizeStoredReminders(list) {
  if (!Array.isArray(list)) return [];
  const result = [];
  for (const item of list) {
    try {
      result.push(normalizeReminder(item, { ...item, days: item.days || [], date: item.date || null }));
    } catch (error) {
      console.warn(`Recordatorio inválido descartado: ${error.message}`);
    }
  }
  return result;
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
  const { includeChangelog = false, boardColumnMap = null, keepTransitions = false } = options;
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
        all.push(analyzeIssueChangelog(mapped, { boardColumnMap, keepTransitions }));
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

// Sprint activo con el historial de cambios de cada historia (para alertas y standup).
async function fetchMyDaySnapshot() {
  const [storyPointsFieldId, myself, boardColumnMap, activeSprints] = await Promise.all([
    resolveStoryPointsFieldId(),
    resolveJiraMyself(),
    resolveBoardColumnMap(),
    jiraRequest(`/rest/agile/1.0/board/${encodeURIComponent(jiraConfig.boardId)}/sprint?state=active`)
  ]);
  const sprint = activeSprints.values?.[0] || null;
  if (!sprint) {
    return { sprint: null, user: myself, issues: [] };
  }
  const issues = await fetchSprintIssues(sprint.id, storyPointsFieldId, {
    includeChangelog: true,
    boardColumnMap,
    keepTransitions: true
  });
  return { sprint, user: myself, issues };
}

function getStaticRoot() {
  if (fsSync.existsSync(path.join(CLIENT_DIST_DIR, "index.html"))) {
    return CLIENT_DIST_DIR;
  }
  return PUBLIC_DIR;
}

// Se memoriza la promesa (no el resultado) para que las peticiones simultáneas
// al arrancar esperen la misma consulta en lugar de recibir null.
function resolveStoryPointsFieldId() {
  if (!jiraStoryPointsFieldPromise) {
    jiraStoryPointsFieldPromise = jiraRequest("/rest/api/3/field")
      .then((fields) => {
        const match = (fields || []).find((field) => {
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
        return match?.id || null;
      })
      .catch(() => {
        // Si Jira falla, se reintenta en la próxima petición.
        jiraStoryPointsFieldPromise = null;
        return null;
      });
  }
  return jiraStoryPointsFieldPromise;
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
      // El propio registro hace de "existente": conserva id, creación, completado y última edición del respaldo.
      const keepUpdatedAt = (normalized, item) =>
        typeof item.updatedAt === "string" && item.updatedAt ? { ...normalized, updatedAt: item.updatedAt } : normalized;
      const tasks = incoming.tasks.map((item) => keepUpdatedAt(normalizeTask(item, item), item));
      const vault = incoming.vault.map((item) => keepUpdatedAt(normalizeVaultEntry(item, item), item));
      const settings = incoming.settings
        ? normalizeSettings(incoming.settings, data.settings)
        : data.settings;
      const reminders = Array.isArray(incoming.reminders)
        ? incoming.reminders.map((item) => normalizeReminder(item))
        : data.reminders;

      await createBackup(store.dataPath, store.backupsDir, backupKeep());
      data = { version: 1, tasks, vault, settings, reminders };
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

  if (req.method === "GET" && pathname === "/api/my-day") {
    const now = new Date();
    const configError = getJiraConfigError();
    let jiraSnapshot = null;
    let jiraError = configError;

    if (!configError) {
      const forceRefresh = searchParams?.get("refresh") === "1";
      if (!forceRefresh && myDayCache.payload && myDayCache.expiresAt > now.getTime()) {
        jiraSnapshot = myDayCache.payload;
      } else {
        try {
          jiraSnapshot = await fetchMyDaySnapshot();
          myDayCache = {
            expiresAt: now.getTime() + data.settings.metrics.cacheMinutes * 60 * 1000,
            payload: jiraSnapshot
          };
        } catch (error) {
          jiraError = error.message;
        }
      }
    }

    const myIssues = jiraSnapshot
      ? jiraSnapshot.issues.filter((issue) => matchesUser(issue, jiraSnapshot.user))
      : [];
    return jsonResponse(res, 200, {
      generatedAt: now.toISOString(),
      jiraConfigured: !configError,
      jiraError,
      user: jiraSnapshot?.user || null,
      jira: jiraSnapshot
        ? buildJiraDay({
            sprint: jiraSnapshot.sprint,
            issues: jiraSnapshot.issues,
            user: jiraSnapshot.user,
            staleDays: data.settings.myDay.staleDays,
            now
          })
        : null,
      standup: buildStandup({ tasks: data.tasks, myIssues, user: jiraSnapshot?.user || null, now })
    });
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

  // ---------- Notificaciones ----------

  if (req.method === "GET" && pathname === "/api/notifications/stream") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive"
    });
    res.write("retry: 5000\n\n");
    res.write(`event: unread\ndata: ${JSON.stringify({ unread: notificationCenter.unreadCount() })}\n\n`);
    sseClients.add(res);
    req.on("close", () => sseClients.delete(res));
    return;
  }

  if (req.method === "GET" && pathname === "/api/notifications") {
    return jsonResponse(res, 200, notificationsSnapshot());
  }

  if (req.method === "GET" && pathname === "/api/notifications/status") {
    return jsonResponse(res, 200, {
      nativeSupported: nativeNotificationsSupported(),
      platform: process.platform,
      openTabs: sseClients.size,
      jira: {
        configured: !getJiraConfigError(),
        lastCheckedAt: notificationCenter.state.jira.lastCheckedAt,
        lastError: notificationCenter.state.jira.lastError
      },
      autostart: await getAutostart()
    });
  }

  if (req.method === "POST" && pathname === "/api/notifications/read-all") {
    notificationCenter.markAllRead();
    await notificationCenter.save();
    sseSend("unread", { unread: 0 });
    return jsonResponse(res, 200, notificationsSnapshot());
  }

  if (req.method === "DELETE" && pathname === "/api/notifications") {
    notificationCenter.clear();
    await notificationCenter.save();
    sseSend("unread", { unread: 0 });
    return jsonResponse(res, 200, notificationsSnapshot());
  }

  if (req.method === "POST" && pathname === "/api/notifications/test") {
    let body = {};
    try {
      body = await parseBody(req);
    } catch {}
    const item = notificationCenter.add({
      type: "test",
      title: "Notificación de prueba",
      body: "Si ves esto, los avisos de Task Vault funcionan."
    });
    await notificationCenter.save();
    sseSend("notification", { notification: item, alert: body.channel !== "native" });
    sseSend("unread", { unread: notificationCenter.unreadCount() });
    // channel "native": fuerza la notificación del sistema aunque haya pestañas abiertas (para probarla).
    if (body.channel === "native") {
      const result = await sendNativeNotification({ title: item.title, body: item.body, url: appUrl() });
      return jsonResponse(res, result.ok ? 200 : 502, result);
    }
    return jsonResponse(res, 200, { ok: true });
  }

  const notificationMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/(read|snooze)$/);
  if (notificationMatch && req.method === "POST") {
    const [, id, action] = notificationMatch;
    if (action === "read") {
      const item = notificationCenter.markRead(id);
      if (!item) return notFound(res);
      await notificationCenter.save();
      sseSend("unread", { unread: notificationCenter.unreadCount() });
      return jsonResponse(res, 200, item);
    }
    try {
      const body = await parseBody(req);
      const minutes = Number(body.minutes);
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 7 * 24 * 60) {
        return jsonResponse(res, 400, { error: "Tiempo para posponer inválido" });
      }
      const item = notificationCenter.snooze(id, new Date(Date.now() + minutes * 60 * 1000));
      if (!item) return notFound(res);
      await notificationCenter.save();
      sseSend("unread", { unread: notificationCenter.unreadCount() });
      return jsonResponse(res, 200, notificationsSnapshot());
    } catch (error) {
      return jsonResponse(res, 400, { error: error.message });
    }
  }

  // ---------- Recordatorios ----------

  const reminderMatch = pathname.match(/^\/api\/reminders(?:\/([^/]+))?$/);
  if (reminderMatch) {
    const id = reminderMatch[1];
    if (req.method === "GET" && !id) {
      const now = new Date();
      return jsonResponse(res, 200, { reminders: data.reminders.map((item) => reminderView(item, now)) });
    }
    if (req.method === "POST" && !id) {
      try {
        const reminder = normalizeReminder(await parseBody(req));
        data.reminders.push(reminder);
        await persistData();
        return jsonResponse(res, 201, reminderView(reminder));
      } catch (error) {
        return jsonResponse(res, 400, { error: error.message });
      }
    }
    const idx = id ? data.reminders.findIndex((item) => item.id === id) : -1;
    if (id && idx === -1) return notFound(res);
    if (req.method === "PUT" && id) {
      try {
        const reminder = normalizeReminder(await parseBody(req), data.reminders[idx]);
        data.reminders[idx] = reminder;
        await persistData();
        return jsonResponse(res, 200, reminderView(reminder));
      } catch (error) {
        return jsonResponse(res, 400, { error: error.message });
      }
    }
    if (req.method === "DELETE" && id) {
      data.reminders.splice(idx, 1);
      await persistData();
      return jsonResponse(res, 204, {});
    }
  }

  // ---------- Iniciar con el sistema ----------

  if (pathname === "/api/system/autostart") {
    if (req.method === "GET") {
      return jsonResponse(res, 200, await getAutostart());
    }
    if (req.method === "PUT") {
      try {
        const body = await parseBody(req);
        const result = await setAutostart(Boolean(body.enabled), {
          nodePath: process.execPath,
          serverPath: path.join(ROOT, "server.js"),
          cwd: ROOT,
          logPath: path.join(DATA_DIR, "server.log")
        });
        return jsonResponse(res, 200, result);
      } catch (error) {
        return jsonResponse(res, 400, { error: error.message });
      }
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
  data.reminders = normalizeStoredReminders(data.reminders);
  applySettings(data.settings);
  await createBackup(store.dataPath, store.backupsDir, backupKeep());

  notificationCenter = new NotificationCenter(path.join(DATA_DIR, "notifications.json"));
  await notificationCenter.load();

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

  server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
      // Ya hay una instancia corriendo (p. ej. la que arranca con el sistema): solo se abre la app.
      const address = `http://${HOST}:${PORT}`;
      console.log(`Task Vault ya está corriendo en ${address}`);
      if (!process.env.NO_OPEN) openBrowser(address);
      process.exitCode = 0;
      return;
    }
    console.error(error);
    process.exitCode = 1;
  });

  server.listen(PORT, HOST, () => {
    const address = `http://${HOST}:${PORT}`;
    console.log(`Local Task Vault running at ${address}`);
    startScheduler();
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
