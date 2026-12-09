const fs = require("node:fs/promises");

const STAGES = ["todo", "dev", "blocked", "qa", "done"];

const VIEW_KEYS = [
  "tasks:operational-today",
  "tasks:operational-overdue",
  "tasks:operational-priority",
  "tasks:operational-all",
  "tasks:operational-done",
  "jira:sprint",
  "jira:metrics",
  "vault:all",
  "vault:favorites"
];

const DEFAULT_SETTINGS = Object.freeze({
  general: Object.freeze({ defaultView: "tasks:operational-today" }),
  metrics: Object.freeze({ closedSprints: 5, cacheMinutes: 2, columnStages: Object.freeze({}) }),
  backups: Object.freeze({ keep: 30, everyNChanges: 15 })
});

function clampInt(value, min, max, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function normalizeColumnStages(input, fallback) {
  if (input === undefined) return { ...fallback };
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("columnStages must be an object");
  }
  const result = {};
  for (const [rawName, stage] of Object.entries(input)) {
    const name = String(rawName).trim().toLowerCase();
    if (!name) continue;
    // "auto" (o vacío) quita la asignación manual y vuelve a la clasificación por palabras clave
    if (stage === "auto" || stage === "" || stage === null) continue;
    if (!STAGES.includes(stage)) {
      throw new Error(`Invalid stage "${stage}" for column "${rawName}"`);
    }
    result[name] = stage;
  }
  return result;
}

/**
 * Combina `input` (parcial) sobre `current` y valida cada campo.
 * Los campos ausentes conservan su valor actual; los numéricos se acotan a un rango seguro.
 */
function normalizeSettings(input = {}, current = DEFAULT_SETTINGS) {
  const base = current || DEFAULT_SETTINGS;
  const general = input.general || {};
  const metrics = input.metrics || {};
  const backups = input.backups || {};

  const defaultView = general.defaultView ?? base.general?.defaultView ?? DEFAULT_SETTINGS.general.defaultView;
  if (!VIEW_KEYS.includes(defaultView)) {
    throw new Error("Invalid default view");
  }

  return {
    general: { defaultView },
    metrics: {
      closedSprints: clampInt(
        metrics.closedSprints ?? base.metrics?.closedSprints,
        1,
        20,
        DEFAULT_SETTINGS.metrics.closedSprints
      ),
      cacheMinutes: clampInt(
        metrics.cacheMinutes ?? base.metrics?.cacheMinutes,
        0,
        60,
        DEFAULT_SETTINGS.metrics.cacheMinutes
      ),
      columnStages: normalizeColumnStages(metrics.columnStages, base.metrics?.columnStages || {})
    },
    backups: {
      keep: clampInt(backups.keep ?? base.backups?.keep, 5, 500, DEFAULT_SETTINGS.backups.keep),
      everyNChanges: clampInt(
        backups.everyNChanges ?? base.backups?.everyNChanges,
        1,
        500,
        DEFAULT_SETTINGS.backups.everyNChanges
      )
    }
  };
}

const JIRA_ENV_KEYS = {
  baseUrl: "JIRA_BASE_URL",
  email: "JIRA_EMAIL",
  apiToken: "JIRA_API_TOKEN",
  boardId: "JIRA_BOARD_ID"
};

/**
 * Valida la conexión a Jira. Un token vacío o ausente conserva el actual (nunca se envía al navegador).
 */
function normalizeJiraConfig(input = {}, current = {}) {
  const clean = (value) => (value === undefined || value === null ? "" : String(value).trim());
  for (const [field, value] of Object.entries(input)) {
    if (/[\r\n"]/.test(clean(value))) {
      throw new Error(`Invalid characters in ${field}`);
    }
  }

  let baseUrl = clean(input.baseUrl ?? current.baseUrl).replace(/\/+$/, "");
  if (baseUrl) {
    let parsed;
    try {
      parsed = new URL(baseUrl);
    } catch {
      throw new Error("La URL de Jira no es válida");
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error("La URL de Jira debe empezar con https://");
    }
    baseUrl = `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, "")}`;
  }

  const email = clean(input.email ?? current.email);
  const boardId = clean(input.boardId ?? current.boardId);
  if (boardId && !/^\d+$/.test(boardId)) {
    throw new Error("El ID del tablero debe ser numérico");
  }
  const newToken = clean(input.apiToken);
  const apiToken = newToken || clean(current.apiToken);

  return { baseUrl, email, apiToken, boardId };
}

function formatEnvLine(key, value) {
  return `export ${key}="${value}"`;
}

/**
 * Reescribe solo las claves indicadas en el contenido de un archivo .env, conservando
 * comentarios y el resto de variables. Las claves con valor vacío se eliminan.
 */
function updateEnvContent(content, updates) {
  const lines = content ? content.split(/\r?\n/) : [];
  const pending = new Map(Object.entries(updates));
  const output = [];

  for (const line of lines) {
    const trimmed = line.trim();
    const normalized = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
    const eq = normalized.indexOf("=");
    const key = eq > 0 ? normalized.slice(0, eq).trim() : null;
    if (key && !trimmed.startsWith("#") && pending.has(key)) {
      const value = pending.get(key);
      pending.delete(key);
      if (value) output.push(formatEnvLine(key, value));
      continue;
    }
    output.push(line);
  }

  while (output.length && output[output.length - 1] === "") output.pop();
  for (const [key, value] of pending) {
    if (value) output.push(formatEnvLine(key, value));
  }
  return `${output.join("\n")}\n`;
}

async function writeEnvFile(envPath, updates) {
  let content = "";
  try {
    content = await fs.readFile(envPath, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const next = updateEnvContent(content, updates);
  const tmpPath = `${envPath}.tmp`;
  await fs.writeFile(tmpPath, next, "utf8");
  await fs.rename(tmpPath, envPath);
}

module.exports = {
  DEFAULT_SETTINGS,
  JIRA_ENV_KEYS,
  STAGES,
  VIEW_KEYS,
  normalizeJiraConfig,
  normalizeSettings,
  updateEnvContent,
  writeEnvFile
};
