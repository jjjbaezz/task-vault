const { isStoryType, matchesUser, summarizeIssues } = require("./jira-metrics");

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const OPEN_STAGE_ORDER = { dev: 0, qa: 1, blocked: 2, todo: 3 };
const ATTENTION_ORDER = { returned: 0, blocked: 1, stale: 2 };

function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function localDateString(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isWeekend(date) {
  const day = date.getDay();
  return day === 0 || day === 6;
}

/** Milisegundos dentro de días hábiles (lunes a viernes, hora local) en [startMs, endMs]. */
function businessMsBetween(startMs, endMs) {
  if (endMs <= startMs) return 0;
  let total = 0;
  let cursor = startOfDay(startMs);

  while (cursor.getTime() < endMs) {
    const dayStart = cursor.getTime();
    const next = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1);
    const dayEnd = next.getTime();
    if (!isWeekend(cursor)) {
      const segStart = Math.max(startMs, dayStart);
      const segEnd = Math.min(endMs, dayEnd);
      if (segEnd > segStart) total += segEnd - segStart;
    }
    cursor = next;
  }
  return total;
}

/** Días hábiles (lun–vie) restantes hasta endDate, redondeados hacia arriba. */
function businessDaysRemaining(endDate, now = new Date()) {
  if (!endDate) return null;
  const endMs = Date.parse(endDate);
  if (Number.isNaN(endMs)) return null;
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  return Math.max(0, Math.ceil(businessMsBetween(nowMs, endMs) / MS_PER_DAY));
}

/** Inicio (00:00 local) del día hábil anterior: el lunes devuelve el viernes. */
function previousWorkdayStart(now = new Date()) {
  const d = startOfDay(now);
  do {
    d.setDate(d.getDate() - 1);
  } while (isWeekend(d));
  return d;
}

function sinceLabel(since, now = new Date()) {
  const yesterday = startOfDay(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (since.getTime() === yesterday.getTime()) return "Ayer";
  const weekday = since.toLocaleDateString("es-ES", { weekday: "long" });
  return `Desde el ${weekday}`;
}

function isChangeByUser(change, user) {
  if (!user) return false;
  if (user.accountId && change.byAccountId) return change.byAccountId === user.accountId;
  if (user.displayName && change.by) {
    return change.by.toLowerCase() === user.displayName.toLowerCase();
  }
  return false;
}

function withoutTransitions(issue) {
  const { statusChanges, ...rest } = issue;
  return rest;
}

/**
 * Elige el motivo más importante por el que una historia abierta necesita atención:
 * devuelta en este sprint > bloqueada > quieta demasiados días en desarrollo o QA.
 * Una bloqueada solo cuenta si lleva al menos `staleDays` en esa columna: un bloqueo
 * recién puesto todavía no pide acción.
 */
function attentionFor(issue, { sprintStartMs, staleDays }) {
  const lastReturn = (issue.returnEvents || [])[issue.returnEvents.length - 1];
  const lastReturnMs = lastReturn ? Date.parse(lastReturn.at) : NaN;
  if (lastReturn && !Number.isNaN(lastReturnMs) && lastReturnMs >= sprintStartMs) {
    return {
      kind: "returned",
      days: issue.agingDays,
      detail: `Devuelta de ${lastReturn.fromStatus} a ${lastReturn.toStatus} por ${lastReturn.by}`,
      at: lastReturn.at
    };
  }
  if (issue.flagged) {
    return { kind: "blocked", days: issue.agingDays, detail: `Con impedimento en ${issue.status}` };
  }
  if (issue.stage === "blocked" && issue.agingDays >= staleDays) {
    return { kind: "blocked", days: issue.agingDays, detail: `Bloqueada en ${issue.status}` };
  }
  if ((issue.stage === "dev" || issue.stage === "qa") && issue.agingDays >= staleDays) {
    return { kind: "stale", days: issue.agingDays, detail: `Sin moverse en ${issue.status}` };
  }
  return null;
}

function progressFrom(summary) {
  return {
    totalCount: summary.totalCount,
    completedCount: summary.completedCount,
    totalPoints: summary.totalPoints,
    completedPoints: summary.completedPoints,
    pointsCompletionRate: summary.pointsCompletionRate
  };
}

/**
 * Resumen del sprint activo para el usuario: avance, historias abiertas y alertas.
 * `issues` son historias ya analizadas con analyzeIssueChangelog.
 */
function buildJiraDay({ sprint, issues, user, staleDays = 3, now = new Date() }) {
  if (!sprint) {
    return {
      sprint: null,
      progress: null,
      storiesProgress: null,
      stageCounts: null,
      attention: [],
      openIssues: []
    };
  }
  const mine = issues.filter((issue) => matchesUser(issue, user));
  const open = mine.filter((issue) => !issue.done);
  const summary = summarizeIssues(mine);
  const storiesSummary = summarizeIssues(mine.filter((issue) => isStoryType(issue.issueType)));

  const daysLeft = businessDaysRemaining(sprint.endDate, now);
  const sprintStartMs = sprint.startDate ? Date.parse(sprint.startDate) : 0;

  const stageCounts = { todo: 0, dev: 0, blocked: 0, qa: 0 };
  for (const issue of open) {
    if (stageCounts[issue.stage] !== undefined) stageCounts[issue.stage] += 1;
  }

  const attention = open
    .map((issue) => {
      const reason = attentionFor(issue, {
        sprintStartMs: Number.isNaN(sprintStartMs) ? 0 : sprintStartMs,
        staleDays
      });
      return reason ? { ...reason, issue: withoutTransitions(issue) } : null;
    })
    .filter(Boolean)
    .sort(
      (a, b) => ATTENTION_ORDER[a.kind] - ATTENTION_ORDER[b.kind] || (b.days || 0) - (a.days || 0)
    );

  const openIssues = open
    .map(withoutTransitions)
    .sort(
      (a, b) =>
        (OPEN_STAGE_ORDER[a.stage] ?? 9) - (OPEN_STAGE_ORDER[b.stage] ?? 9) ||
        (b.agingDays || 0) - (a.agingDays || 0)
    );

  return {
    sprint: {
      id: sprint.id,
      name: sprint.name,
      state: sprint.state,
      startDate: sprint.startDate || null,
      endDate: sprint.endDate || null,
      daysLeft
    },
    progress: progressFrom(summary),
    storiesProgress: progressFrom(storiesSummary),
    stageCounts,
    attention,
    openIssues
  };
}

function isTaskForToday(task, today) {
  if (task.status === "done") return false;
  if (task.status === "doing") return true;
  if (task.dueDate) return task.dueDate <= today;
  return task.priority === "urgent";
}

function issueItem(issue, status, stage) {
  return {
    kind: "issue",
    key: issue.key,
    title: issue.summary || "",
    status: status || null,
    stage: stage || null,
    url: issue.browseUrl || null
  };
}

function taskItem(task, stage) {
  return { kind: "task", key: null, title: task.title || "", status: null, stage, url: null };
}

/** Línea de texto plano de un ítem, según la sección del standup. */
function standupLine(item, section) {
  if (item.kind === "task") {
    return section === "yesterday" ? `Completé: ${item.title}` : item.title;
  }
  const head = `${item.key} · ${item.title}`;
  if (section === "yesterday") {
    return item.stage === "done" ? `Completé ${head}` : `${head} → ${item.status}`;
  }
  if (section === "blockers") return `${head} (${item.status})`;
  return head;
}

function bulletList(items) {
  return items.length ? items.map((item) => `- ${item}`).join("\n") : "- Sin novedades";
}

/**
 * Standup "Ayer / Hoy / Bloqueos" a partir de tus tareas locales y de tus historias del sprint.
 * "Ayer" cubre desde el inicio del día hábil anterior hasta ahora.
 */
function buildStandup({ tasks = [], myIssues = [], user = null, now = new Date() }) {
  const since = previousWorkdayStart(now);
  const sinceMs = since.getTime();
  const nowMs = now.getTime();
  const today = localDateString(now);
  const label = sinceLabel(since, now);

  // Cada ítem va estructurado para que la interfaz lo muestre por partes;
  // `text` mantiene la versión en texto plano para copiar y pegar en la daily.
  const yesterday = [];
  for (const issue of myIssues) {
    const changes = (issue.statusChanges || []).filter((change) => {
      const atMs = Date.parse(change.at);
      return atMs >= sinceMs && atMs <= nowMs && isChangeByUser(change, user);
    });
    const last = changes[changes.length - 1];
    if (!last) continue;
    yesterday.push(issueItem(issue, last.toStatus, last.toStage || null));
  }
  for (const task of tasks) {
    const doneMs = task.completedAt ? Date.parse(task.completedAt) : NaN;
    if (task.status === "done" && doneMs >= sinceMs && doneMs <= nowMs) {
      yesterday.push(taskItem(task, "done"));
    }
  }

  const todayItems = [
    ...myIssues
      .filter((issue) => !issue.done && issue.stage === "dev")
      .map((issue) => issueItem(issue, issue.status, issue.stage)),
    ...tasks.filter((task) => isTaskForToday(task, today)).map((task) => taskItem(task, task.status))
  ];

  const blockers = [
    ...myIssues
      .filter((issue) => !issue.done && (issue.stage === "blocked" || issue.flagged))
      .map((issue) => issueItem(issue, issue.flagged && issue.stage !== "blocked" ? `${issue.status} · Impedimento` : issue.status, "blocked")),
    ...tasks.filter((task) => task.status === "blocked").map((task) => taskItem(task, "blocked"))
  ];

  const text = [
    `${label}:`,
    bulletList(yesterday.map((item) => standupLine(item, "yesterday"))),
    "Hoy:",
    bulletList(todayItems.map((item) => standupLine(item, "today"))),
    "Bloqueos:",
    blockers.length ? bulletList(blockers.map((item) => standupLine(item, "blockers"))) : "- Ninguno"
  ].join("\n");

  return {
    since: since.toISOString(),
    sinceLabel: label,
    yesterday,
    today: todayItems,
    blockers,
    text
  };
}

module.exports = {
  buildJiraDay,
  buildStandup,
  businessDaysRemaining,
  businessMsBetween,
  isTaskForToday,
  previousWorkdayStart
};
