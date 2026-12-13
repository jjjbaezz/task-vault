const fs = require("node:fs/promises");

const STAGES = ["todo", "dev", "blocked", "qa", "done"];

const VIEW_KEYS = [
  "home:my-day",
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
  general: Object.freeze({ defaultView: "home:my-day" }),
  myDay: Object.freeze({ staleDays: 3 }),
  metrics: Object.freeze({ closedSprints: 5, cacheMinutes: 2 }),
  // Tableros guardados; solo uno está activo a la vez (Sprint, Métricas y Mi día usan ese).
  jira: Object.freeze({ activeBoardId: "", boards: Object.freeze([]) }),
  backups: Object.freeze({ keep: 30, everyNChanges: 15 }),
  notifications: Object.freeze({
    // Notificación nativa del sistema (Windows / macOS) cuando no hay ninguna pestaña de la app abierta.
    native: true,
    quietHours: Object.freeze({ enabled: false, start: "19:00", end: "08:00", weekends: true }),
    jira: Object.freeze({ enabled: true, returned: true, comments: true, pollMinutes: 5 }),
    tasks: Object.freeze({ enabled: true, time: "09:00", leadDays: 1, overdue: true })
  })
});

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function normalizeTime(value, fallback, field) {
  if (value === undefined || value === null) return fallback;
  const text = String(value).trim();
  if (!TIME_PATTERN.test(text)) {
    throw new Error(`Hora inválida en ${field} (usa HH:MM)`);
  }
  return text;
}

function pickBool(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

function normalizeNotificationSettings(input = {}, base = {}) {
  const defaults = DEFAULT_SETTINGS.notifications;
  const quiet = input.quietHours || {};
  const baseQuiet = base.quietHours || defaults.quietHours;
  const jira = input.jira || {};
  const baseJira = base.jira || defaults.jira;
  const tasks = input.tasks || {};
  const baseTasks = base.tasks || defaults.tasks;

  return {
    native: pickBool(input.native, base.native ?? defaults.native),
    quietHours: {
      enabled: pickBool(quiet.enabled, baseQuiet.enabled ?? defaults.quietHours.enabled),
      start: normalizeTime(quiet.start, baseQuiet.start ?? defaults.quietHours.start, "inicio del silencio"),
      end: normalizeTime(quiet.end, baseQuiet.end ?? defaults.quietHours.end, "fin del silencio"),
      weekends: pickBool(quiet.weekends, baseQuiet.weekends ?? defaults.quietHours.weekends)
    },
    jira: {
      enabled: pickBool(jira.enabled, baseJira.enabled ?? defaults.jira.enabled),
      returned: pickBool(jira.returned, baseJira.returned ?? defaults.jira.returned),
      comments: pickBool(jira.comments, baseJira.comments ?? defaults.jira.comments),
      pollMinutes: clampInt(jira.pollMinutes ?? baseJira.pollMinutes, 1, 60, defaults.jira.pollMinutes)
    },
    tasks: {
      enabled: pickBool(tasks.enabled, baseTasks.enabled ?? defaults.tasks.enabled),
      time: normalizeTime(tasks.time, baseTasks.time ?? defaults.tasks.time, "hora del aviso de tareas"),
      leadDays: clampInt(tasks.leadDays ?? baseTasks.leadDays, 0, 7, defaults.tasks.leadDays),
      overdue: pickBool(tasks.overdue, baseTasks.overdue ?? defaults.tasks.overdue)
    }
  };
}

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

const MAX_BOARDS = 20;

/**
 * Tableros guardados. Cada uno tiene sus propias asignaciones columna → etapa, porque dos equipos
 * pueden usar el mismo nombre de columna con significados distintos.
 * `legacyColumnStages` viene de la versión de un solo tablero (`metrics.columnStages`): se aplica
 * al tablero activo para no perder lo que el usuario ya había ajustado.
 */
function normalizeJiraBoards(input, base, legacyColumnStages) {
  const current = base && Array.isArray(base.boards) ? base : DEFAULT_SETTINGS.jira;
  const source = input || {};
  let boards;

  if (source.boards === undefined) {
    boards = current.boards.map((board) => ({
      ...board,
      columnStages: { ...(board.columnStages || {}) },
      quickTransitionStatus: String(board.quickTransitionStatus ?? "").trim().slice(0, 80)
    }));
  } else {
    if (!Array.isArray(source.boards)) {
      throw new Error("boards must be an array");
    }
    const seen = new Set();
    boards = [];
    for (const raw of source.boards) {
      const id = String(raw?.id ?? "").trim();
      if (!/^\d+$/.test(id)) {
        throw new Error("El ID del tablero debe ser numérico");
      }
      if (seen.has(id)) continue;
      seen.add(id);
      const previous = current.boards.find((board) => board.id === id);
      boards.push({
        id,
        name: String(raw.name ?? previous?.name ?? "").trim().slice(0, 120),
        projectKey: String(raw.projectKey ?? previous?.projectKey ?? "").trim().slice(0, 40),
        columnStages: normalizeColumnStages(raw.columnStages, previous?.columnStages || {}),
        quickTransitionStatus: String(
          raw.quickTransitionStatus ?? previous?.quickTransitionStatus ?? ""
        )
          .trim()
          .slice(0, 80)
      });
    }
    if (boards.length > MAX_BOARDS) {
      throw new Error(`Puedes guardar hasta ${MAX_BOARDS} tableros`);
    }
  }

  let activeBoardId = String(source.activeBoardId ?? current.activeBoardId ?? "").trim();
  if (!boards.some((board) => board.id === activeBoardId)) {
    activeBoardId = boards[0]?.id || "";
  }

  if (legacyColumnStages !== undefined && activeBoardId) {
    const target = boards.find((board) => board.id === activeBoardId);
    target.columnStages = normalizeColumnStages(legacyColumnStages, target.columnStages);
  }

  return { activeBoardId, boards };
}

/** El tablero activo, o null si no hay ninguno. */
function getActiveBoard(settings) {
  const jira = settings?.jira;
  if (!jira || !Array.isArray(jira.boards)) return null;
  return jira.boards.find((board) => board.id === jira.activeBoardId) || null;
}

/**
 * Combina `input` (parcial) sobre `current` y valida cada campo.
 * Los campos ausentes conservan su valor actual; los numéricos se acotan a un rango seguro.
 */
function normalizeSettings(input = {}, current = DEFAULT_SETTINGS) {
  const base = current || DEFAULT_SETTINGS;
  const general = input.general || {};
  const myDay = input.myDay || {};
  const metrics = input.metrics || {};
  const backups = input.backups || {};
  const notifications = input.notifications || {};

  const defaultView = general.defaultView ?? base.general?.defaultView ?? DEFAULT_SETTINGS.general.defaultView;
  if (!VIEW_KEYS.includes(defaultView)) {
    throw new Error("Invalid default view");
  }

  return {
    general: { defaultView },
    myDay: {
      staleDays: clampInt(myDay.staleDays ?? base.myDay?.staleDays, 1, 30, DEFAULT_SETTINGS.myDay.staleDays)
    },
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
      )
    },
    jira: normalizeJiraBoards(input.jira, base.jira, metrics.columnStages),
    backups: {
      keep: clampInt(backups.keep ?? base.backups?.keep, 5, 500, DEFAULT_SETTINGS.backups.keep),
      everyNChanges: clampInt(
        backups.everyNChanges ?? base.backups?.everyNChanges,
        1,
        500,
        DEFAULT_SETTINGS.backups.everyNChanges
      )
    },
    notifications: normalizeNotificationSettings(notifications, base.notifications || {})
  };
}

const JIRA_ENV_KEYS = {
  baseUrl: "JIRA_BASE_URL",
  email: "JIRA_EMAIL",
  apiToken: "JIRA_API_TOKEN",
  // Solo se lee para migrar instalaciones de un solo tablero; al guardar la conexión se elimina.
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
  const newToken = clean(input.apiToken);
  const apiToken = newToken || clean(current.apiToken);

  // El tablero ya no es parte de la conexión: se elige en Configuración → Tableros (settings.jira).
  return { baseUrl, email, apiToken };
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
  TIME_PATTERN,
  VIEW_KEYS,
  getActiveBoard,
  normalizeJiraConfig,
  normalizeSettings,
  updateEnvContent,
  writeEnvFile
};
