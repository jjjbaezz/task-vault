const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const INITIAL_DATA = {
  version: 1,
  tasks: [],
  vault: [],
  jiraNotes: {}
};

function nowIso() {
  return new Date().toISOString();
}

function createId() {
  if (typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function ensureStore(dataDir) {
  const backupsDir = path.join(dataDir, "backups");
  await fs.mkdir(backupsDir, { recursive: true });

  const dataPath = path.join(dataDir, "data.json");
  try {
    await fs.access(dataPath);
  } catch {
    await writeDataAtomic(dataPath, INITIAL_DATA);
  }

  return { dataPath, backupsDir };
}

async function readData(dataPath) {
  const raw = await fs.readFile(dataPath, "utf8");
  const data = JSON.parse(raw);
  if (!Array.isArray(data.tasks) || !Array.isArray(data.vault)) {
    throw new Error("Invalid data.json shape");
  }
  for (const entry of data.vault) {
    if (entry && entry.type === "access") entry.type = "link";
  }
  data.jiraNotes = normalizeJiraNotes(data.jiraNotes);
  return data;
}

async function writeDataAtomic(dataPath, data) {
  const tmpPath = `${dataPath}.tmp`;
  const payload = JSON.stringify(data, null, 2);
  await fs.writeFile(tmpPath, payload, "utf8");
  await fs.rename(tmpPath, dataPath);
}

function backupFileName(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const h = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  const sec = String(date.getSeconds()).padStart(2, "0");
  return `data-${y}${m}${d}-${h}${min}${sec}.json`;
}

async function createBackup(dataPath, backupsDir, keep = 30) {
  const source = await fs.readFile(dataPath, "utf8");
  // Nunca sobrescribir un respaldo: dos importaciones seguidas no deben borrar la copia de los datos originales.
  // El sufijo "_N" ordena después del nombre base, así el recorte sigue borrando primero los más antiguos.
  const base = backupFileName().replace(/\.json$/, "");
  let dest;
  for (let attempt = 1; ; attempt += 1) {
    dest = path.join(backupsDir, attempt === 1 ? `${base}.json` : `${base}_${attempt}.json`);
    try {
      await fs.writeFile(dest, source, { encoding: "utf8", flag: "wx" });
      break;
    } catch (error) {
      if (error.code !== "EEXIST" || attempt >= 100) throw error;
    }
  }
  await trimBackups(backupsDir, keep);
  return dest;
}

async function trimBackups(backupsDir, keep = 30) {
  const files = await fs.readdir(backupsDir);
  const jsonFiles = files
    .filter((name) => name.endsWith(".json"))
    .sort();
  if (jsonFiles.length <= keep) {
    return;
  }
  const toDelete = jsonFiles.slice(0, jsonFiles.length - keep);
  await Promise.all(
    toDelete.map((name) => fs.unlink(path.join(backupsDir, name)))
  );
}

function normalizeTask(input, existing = null) {
  if (!input.title || !String(input.title).trim()) {
    throw new Error("Task title is required");
  }
  const allowedPriority = new Set(["urgent", "high", "medium", "low"]);
  const allowedStatus = new Set(["todo", "doing", "blocked", "done"]);
  const now = nowIso();
  const status = input.status || existing?.status || "todo";
  if (!allowedStatus.has(status)) {
    throw new Error("Invalid task status");
  }
  const priority = input.priority || existing?.priority || "medium";
  if (!allowedPriority.has(priority)) {
    throw new Error("Invalid task priority");
  }
  const allowedWorkTypes = new Set(["operativa"]);
  const workType = input.workType || existing?.workType || "operativa";
  if (!allowedWorkTypes.has(workType)) {
    throw new Error("Invalid task work type");
  }
  const jiraIssueKey = input.jiraIssueKey
    ? String(input.jiraIssueKey).trim().toUpperCase()
    : null;
  return {
    id: existing?.id || input.id || createId(),
    title: String(input.title).trim(),
    notes: input.notes ? String(input.notes) : "",
    priority,
    dueDate: input.dueDate || null,
    status,
    workType,
    jiraIssueKey,
    project: input.project ? String(input.project).trim() : "",
    tags: Array.isArray(input.tags)
      ? input.tags.map((tag) => String(tag).trim()).filter(Boolean)
      : [],
    subtasks: Array.isArray(input.subtasks)
      ? input.subtasks.map((item) => ({
          id: item.id || createId(),
          title: String(item.title || "").trim(),
          done: Boolean(item.done)
        }))
      : [],
    links: Array.isArray(input.links)
      ? input.links.map((item) => String(item))
      : [],
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    completedAt:
      status === "done" ? existing?.completedAt || now : null
  };
}

function normalizeVaultEntry(input, existing = null) {
  if (!input.title || !String(input.title).trim()) {
    throw new Error("Vault title is required");
  }
  const allowedType = new Set(["link", "runbook", "command", "note"]);
  // "access" se eliminó: las entradas viejas (y los respaldos que las traigan) pasan a ser enlaces.
  const rawType = input.type || existing?.type || "note";
  const type = rawType === "access" ? "link" : rawType;
  if (!allowedType.has(type)) {
    throw new Error("Invalid vault type");
  }
  const now = nowIso();
  return {
    id: existing?.id || input.id || createId(),
    type,
    title: String(input.title).trim(),
    content: input.content ? String(input.content) : "",
    meta: typeof input.meta === "object" && input.meta ? input.meta : {},
    tags: Array.isArray(input.tags)
      ? input.tags.map((tag) => String(tag).trim()).filter(Boolean)
      : [],
    favorite: Boolean(input.favorite),
    lastUsedAt: existing?.lastUsedAt || input.lastUsedAt || null,
    createdAt: existing?.createdAt || now,
    updatedAt: now
  };
}

function normalizeJiraIssueKey(value) {
  const key = String(value || "").trim().toUpperCase();
  if (!key || !/^[A-Z][A-Z0-9_]{0,20}-\d+$/.test(key)) return null;
  return key;
}

function normalizeJiraNotes(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const result = {};
  for (const [rawKey, rawValue] of Object.entries(input)) {
    const key = normalizeJiraIssueKey(rawKey);
    if (!key) continue;
    const rawContent =
      typeof rawValue === "string"
        ? rawValue
        : rawValue && typeof rawValue === "object"
          ? rawValue.content
          : "";
    const content = String(rawContent ?? "").slice(0, 10000);
    if (!content.trim()) continue;
    const updatedAt =
      rawValue && typeof rawValue === "object" && typeof rawValue.updatedAt === "string" && rawValue.updatedAt
        ? rawValue.updatedAt
        : nowIso();
    result[key] = { content, updatedAt };
  }
  return result;
}

module.exports = {
  INITIAL_DATA,
  createBackup,
  createId,
  ensureStore,
  normalizeJiraIssueKey,
  normalizeJiraNotes,
  normalizeTask,
  normalizeVaultEntry,
  readData,
  trimBackups,
  writeDataAtomic
};
