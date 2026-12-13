const fs = require("node:fs/promises");
const { createId } = require("./store");
const { TIME_PATTERN } = require("./settings");

const MAX_NOTIFICATIONS = 200;
const MAX_RECENT_KEYS = 1000;
// Un recordatorio que debió sonar hace más de esto (p. ej. el equipo estaba apagado) ya no se avisa.
const REMINDER_GRACE_MS = 2 * 60 * 60 * 1000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// ---------- Fechas y horas (hora local) ----------

function minutesOf(time) {
  const [h, m] = String(time).split(":").map(Number);
  return h * 60 + m;
}

function localDateString(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function atTime(date, time) {
  const d = new Date(date);
  const minutes = minutesOf(time);
  d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return d;
}

function parseLocalDate(value) {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function addDays(dateString, days) {
  const d = parseLocalDate(dateString);
  d.setDate(d.getDate() + days);
  return localDateString(d);
}

function formatDay(dateString) {
  return parseLocalDate(dateString).toLocaleDateString("es-ES", { day: "numeric", month: "short" });
}

/** true si `now` cae en el horario de silencio (o en fin de semana, si así se configuró). */
function isQuietTime(now, quietHours) {
  if (!quietHours?.enabled) return false;
  const day = now.getDay();
  if (quietHours.weekends && (day === 0 || day === 6)) return true;
  const current = now.getHours() * 60 + now.getMinutes();
  const start = minutesOf(quietHours.start);
  const end = minutesOf(quietHours.end);
  if (start === end) return false;
  // 19:00 → 08:00 cruza la medianoche
  return start < end ? current >= start && current < end : current >= start || current < end;
}

// ---------- Recordatorios propios ----------

function sameSchedule(a, b) {
  return a.time === b.time && a.date === b.date && a.days.join(",") === b.days.join(",");
}

/**
 * Valida un recordatorio. `days` (0 = domingo … 6 = sábado) lo hace repetitivo;
 * sin días es de una sola vez y necesita `date`.
 */
function normalizeReminder(input = {}, existing = null) {
  const title = String(input.title ?? existing?.title ?? "").trim();
  if (!title) throw new Error("El recordatorio necesita un título");
  if (title.length > 200) throw new Error("El título del recordatorio es demasiado largo");

  const time = String(input.time ?? existing?.time ?? "").trim();
  if (!TIME_PATTERN.test(time)) throw new Error("Hora inválida (usa HH:MM)");

  const rawDays = input.days ?? existing?.days ?? [];
  if (!Array.isArray(rawDays)) throw new Error("Los días deben ser una lista");
  const days = [...new Set(rawDays.map(Number))].sort((a, b) => a - b);
  if (days.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) {
    throw new Error("Día de la semana inválido");
  }

  let date = null;
  if (!days.length) {
    date = String(input.date ?? existing?.date ?? "").trim();
    if (!DATE_PATTERN.test(date)) throw new Error("Un recordatorio de una sola vez necesita fecha");
  }

  const now = new Date().toISOString();
  const schedule = { time, days, date };
  const scheduleChanged = !existing || !sameSchedule(schedule, existing);
  const enabled = typeof input.enabled === "boolean" ? input.enabled : existing?.enabled ?? true;
  const reEnabled = Boolean(existing && enabled && !existing.enabled);
  const rawJiraKey = input.jiraIssueKey !== undefined ? input.jiraIssueKey : existing?.jiraIssueKey;
  const jiraIssueKey = rawJiraKey ? String(rawJiraKey).trim().toUpperCase().slice(0, 40) || null : null;

  return {
    id: existing?.id || createId(),
    title,
    notes: String(input.notes ?? existing?.notes ?? "").slice(0, 2000),
    time,
    days,
    date,
    enabled,
    jiraIssueKey,
    // Solo cuentan las ocurrencias posteriores a este momento: al crear, cambiar el horario o
    // reactivar un recordatorio no se dispara de golpe uno que ya pasó.
    armedAt: scheduleChanged || reEnabled ? now : existing.armedAt,
    lastFiredAt: scheduleChanged || reEnabled ? null : existing?.lastFiredAt ?? null,
    createdAt: existing?.createdAt || now,
    updatedAt: now
  };
}

/** La ocurrencia más reciente que ya llegó (≤ now), o null. */
function latestOccurrence(reminder, now) {
  if (!reminder.days.length) {
    const at = atTime(parseLocalDate(reminder.date), reminder.time);
    return at <= now ? at : null;
  }
  for (let offset = 0; offset <= 7; offset += 1) {
    const day = new Date(now);
    day.setDate(day.getDate() - offset);
    const at = atTime(day, reminder.time);
    if (at <= now && reminder.days.includes(at.getDay())) return at;
  }
  return null;
}

/** La próxima ocurrencia futura (> now), o null si ya no volverá a sonar. */
function nextOccurrence(reminder, now) {
  if (!reminder.enabled) return null;
  if (!reminder.days.length) {
    const at = atTime(parseLocalDate(reminder.date), reminder.time);
    return at > now ? at : null;
  }
  for (let offset = 0; offset <= 7; offset += 1) {
    const day = new Date(now);
    day.setDate(day.getDate() + offset);
    const at = atTime(day, reminder.time);
    if (at > now && reminder.days.includes(at.getDay())) return at;
  }
  return null;
}

/**
 * Recordatorios que deben sonar ahora. Devuelve `{ reminder, occurrence, late }`:
 * `late` indica que la ocurrencia pasó hace más del margen y solo hay que marcarla como vista.
 */
function dueReminders(reminders, now) {
  const due = [];
  for (const reminder of reminders || []) {
    if (!reminder.enabled) continue;
    const occurrence = latestOccurrence(reminder, now);
    if (!occurrence) continue;
    const floor = Math.max(
      Date.parse(reminder.armedAt || 0) || 0,
      Date.parse(reminder.lastFiredAt || 0) || 0
    );
    if (occurrence.getTime() <= floor) continue;
    due.push({ reminder, occurrence, late: now - occurrence > REMINDER_GRACE_MS });
  }
  return due;
}

// ---------- Tareas por vencer ----------

/**
 * Avisos de tareas pendientes a partir de la hora configurada:
 * "vence pronto" (una vez por fecha), "vence hoy" (una vez) y "atrasada" (una vez al día).
 */
function taskDueAlerts(tasks, now, config) {
  if (!config?.enabled) return [];
  if (now < atTime(now, config.time)) return [];
  const today = localDateString(now);
  const tomorrow = addDays(today, 1);
  const horizon = addDays(today, config.leadDays);
  const alerts = [];

  for (const task of tasks || []) {
    if (task.status === "done" || !task.dueDate || !DATE_PATTERN.test(task.dueDate)) continue;
    const target = { kind: "task", id: task.id };
    if (task.dueDate < today) {
      if (!config.overdue) continue;
      alerts.push({
        type: "task-overdue",
        dedupeKey: `task-overdue:${task.id}:${today}`,
        title: `Atrasada: ${task.title}`,
        body: `Venció el ${formatDay(task.dueDate)} y sigue pendiente.`,
        target
      });
    } else if (task.dueDate === today) {
      alerts.push({
        type: "task-due",
        dedupeKey: `task-due:${task.id}:${task.dueDate}:today`,
        title: `Vence hoy: ${task.title}`,
        body: task.notes ? task.notes.slice(0, 140) : "Todavía no la has marcado como hecha.",
        target
      });
    } else if (task.dueDate <= horizon) {
      const when = task.dueDate === tomorrow ? "mañana" : `el ${formatDay(task.dueDate)}`;
      alerts.push({
        type: "task-due",
        dedupeKey: `task-due:${task.id}:${task.dueDate}:soon`,
        title: `Vence ${when}: ${task.title}`,
        body: task.notes ? task.notes.slice(0, 140) : "Todavía no la has marcado como hecha.",
        target
      });
    }
  }
  return alerts;
}

// ---------- Jira ----------

/** Texto plano de un documento ADF de Jira (comentarios). */
function adfToText(node) {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(adfToText).join("");
  switch (node.type) {
    case "text":
      return node.text || "";
    case "mention":
      return node.attrs?.text || "@alguien";
    case "emoji":
      return node.attrs?.text || node.attrs?.shortName || "";
    case "hardBreak":
      return " ";
    case "inlineCard":
      return node.attrs?.url || "";
    default: {
      const inner = adfToText(node.content || []);
      const isBlock = ["paragraph", "heading", "listItem", "codeBlock", "blockquote"].includes(node.type);
      return isBlock ? `${inner} ` : inner;
    }
  }
}

function adfMentions(node, accountId) {
  if (!node || !accountId) return false;
  if (Array.isArray(node)) return node.some((child) => adfMentions(child, accountId));
  if (node.type === "mention" && node.attrs?.id === accountId) return true;
  return adfMentions(node.content, accountId);
}

function snippet(text, max = 160) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function isByUser(accountId, displayName, user) {
  if (!user) return false;
  if (user.accountId && accountId) return accountId === user.accountId;
  return Boolean(user.displayName && displayName && displayName.toLowerCase() === user.displayName.toLowerCase());
}

/**
 * Eventos de Jira desde `sinceMs` hechos por otras personas:
 * historias tuyas devueltas a desarrollo y comentarios nuevos (o menciones) en ellas.
 * `commentsByKey` es un Map clave → comentarios crudos de la API (body en ADF).
 */
function jiraEvents({ issues = [], commentsByKey = new Map(), user, sinceMs, config }) {
  const events = [];
  for (const issue of issues) {
    const target = { kind: "jira", key: issue.key, url: issue.browseUrl || null };

    if (config.returned) {
      for (const event of issue.returnEvents || []) {
        const atMs = Date.parse(event.at);
        if (!(atMs > sinceMs) || isByUser(event.byAccountId, event.by, user)) continue;
        events.push({
          type: "jira-returned",
          dedupeKey: `jira-returned:${issue.key}:${event.at}`,
          title: `Te devolvieron ${issue.key}`,
          body: `${event.by} la movió de ${event.fromStatus} a ${event.toStatus} · ${issue.summary}`,
          target
        });
      }
    }

    if (config.comments) {
      for (const comment of commentsByKey.get(issue.key) || []) {
        const createdMs = Date.parse(comment.created);
        const authorId = comment.author?.accountId || null;
        const authorName = comment.author?.displayName || "Alguien";
        if (!(createdMs > sinceMs) || isByUser(authorId, authorName, user)) continue;
        const mentioned = adfMentions(comment.body, user?.accountId);
        events.push({
          type: mentioned ? "jira-mention" : "jira-comment",
          dedupeKey: `jira-comment:${comment.id}`,
          title: mentioned ? `${authorName} te mencionó en ${issue.key}` : `${authorName} comentó en ${issue.key}`,
          body: snippet(adfToText(comment.body)) || issue.summary,
          target
        });
      }
    }
  }
  return events;
}

// ---------- Centro de notificaciones (persistido aparte de data.json) ----------

function emptyState() {
  return { items: [], recentKeys: [], snoozed: [], jira: { lastCheckedAt: null, lastError: null } };
}

class NotificationCenter {
  constructor(filePath) {
    this.filePath = filePath;
    this.state = emptyState();
    this.writing = Promise.resolve();
  }

  async load() {
    try {
      const raw = JSON.parse(await fs.readFile(this.filePath, "utf8"));
      const base = emptyState();
      this.state = {
        items: Array.isArray(raw.items) ? raw.items.slice(0, MAX_NOTIFICATIONS) : base.items,
        recentKeys: Array.isArray(raw.recentKeys) ? raw.recentKeys.slice(-MAX_RECENT_KEYS) : base.recentKeys,
        snoozed: Array.isArray(raw.snoozed) ? raw.snoozed : base.snoozed,
        jira: { ...base.jira, ...(raw.jira || {}) }
      };
    } catch (error) {
      if (error.code !== "ENOENT") {
        console.warn(`No se pudo leer ${this.filePath}, se empieza de cero: ${error.message}`);
      }
      this.state = emptyState();
    }
  }

  /** Escritura atómica y en serie (nunca dos a la vez sobre el mismo archivo). */
  save() {
    const payload = JSON.stringify(this.state, null, 2);
    this.writing = this.writing
      .catch(() => {})
      .then(async () => {
        const tmp = `${this.filePath}.tmp`;
        await fs.writeFile(tmp, payload, "utf8");
        await fs.rename(tmp, this.filePath);
      });
    return this.writing;
  }

  hasKey(key) {
    return Boolean(key) && this.state.recentKeys.includes(key);
  }

  /** Crea una notificación; devuelve null si ya se avisó antes (misma dedupeKey). */
  add({ type, title, body = "", target = null, dedupeKey = null }, { silent = false, now = new Date() } = {}) {
    if (dedupeKey && this.hasKey(dedupeKey)) return null;
    const item = {
      id: createId(),
      type,
      title: String(title).slice(0, 300),
      body: String(body || "").slice(0, 600),
      target,
      createdAt: now.toISOString(),
      readAt: null,
      silent
    };
    this.state.items.unshift(item);
    this.state.items = this.state.items.slice(0, MAX_NOTIFICATIONS);
    if (dedupeKey) {
      this.state.recentKeys.push(dedupeKey);
      this.state.recentKeys = this.state.recentKeys.slice(-MAX_RECENT_KEYS);
    }
    return item;
  }

  list() {
    return this.state.items;
  }

  unreadCount() {
    return this.state.items.filter((item) => !item.readAt).length;
  }

  markRead(id, now = new Date()) {
    const item = this.state.items.find((entry) => entry.id === id);
    if (!item) return null;
    if (!item.readAt) item.readAt = now.toISOString();
    return item;
  }

  markAllRead(now = new Date()) {
    for (const item of this.state.items) {
      if (!item.readAt) item.readAt = now.toISOString();
    }
  }

  clear() {
    this.state.items = [];
  }

  /** Quita la notificación y la vuelve a crear en `until`. */
  snooze(id, until) {
    const index = this.state.items.findIndex((entry) => entry.id === id);
    if (index === -1) return null;
    const [item] = this.state.items.splice(index, 1);
    this.state.snoozed.push({
      fireAt: until.toISOString(),
      notification: { type: item.type, title: item.title, body: item.body, target: item.target }
    });
    return item;
  }

  releaseSnoozes(now = new Date()) {
    const ready = this.state.snoozed.filter((entry) => Date.parse(entry.fireAt) <= now.getTime());
    if (!ready.length) return [];
    this.state.snoozed = this.state.snoozed.filter((entry) => Date.parse(entry.fireAt) > now.getTime());
    return ready.map((entry) => this.add(entry.notification, { now })).filter(Boolean);
  }
}

module.exports = {
  NotificationCenter,
  adfMentions,
  adfToText,
  dueReminders,
  isQuietTime,
  jiraEvents,
  latestOccurrence,
  localDateString,
  nextOccurrence,
  normalizeReminder,
  taskDueAlerts
};
