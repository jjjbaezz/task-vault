function isDoneStatus(statusName) {
  const value = String(statusName || "").toLowerCase();
  return ["done", "closed", "resolved", "completado", "terminado", "finalizado"].some((token) =>
    value.includes(token)
  );
}

function isBugType(issueType) {
  const value = String(issueType || "").toLowerCase();
  return value.includes("bug") || value.includes("defecto");
}

function isStoryType(issueType) {
  const value = String(issueType || "").toLowerCase();
  return value.includes("story") || value.includes("historia");
}

function isTaskType(issueType) {
  const value = String(issueType || "").toLowerCase();
  return value.includes("task") || value.includes("tarea");
}

function toPoints(value) {
  if (value === null || value === undefined || value === "") return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

// Asignaciones manuales columna → etapa definidas en Configuración (claves en minúsculas).
let columnStageOverrides = {};

function setColumnStageOverrides(overrides) {
  columnStageOverrides = overrides && typeof overrides === "object" ? { ...overrides } : {};
}

function classifyColumnName(columnName) {
  const value = String(columnName || "").toLowerCase().trim();
  if (value && columnStageOverrides[value]) {
    return columnStageOverrides[value];
  }
  return autoClassifyColumnName(value);
}

function autoClassifyColumnName(columnName) {
  const value = String(columnName || "").toLowerCase();
  if (!value) return null;
  // "Progress Done" / "Dev Done" = desarrollo terminado, esperando revisión: va antes de "done"
  if (["progress done", "dev done", "development done", "code done"].some((k) => value.includes(k))) {
    return "qa";
  }
  if (["done", "closed", "resolved", "completado", "terminado"].some((k) => value.includes(k))) {
    return "done";
  }
  if (["inspection", "testing", "qa", "review", "progress done", "verific"].some((k) => value.includes(k))) {
    return "qa";
  }
  if (["waiting", "dependen", "block", "bloque", "pausa", "hold"].some((k) => value.includes(k))) {
    return "blocked";
  }
  if (["in progress", "progress", "fixing", "dev", "curso", "desarrollo"].some((k) => value.includes(k))) {
    return "dev";
  }
  if (["to do", "todo", "backlog", "ready", "refinement", "dor", "parking", "requirement", "open"].some((k) => value.includes(k))) {
    return "todo";
  }
  return null;
}

// Etapa según la columna del tablero donde está el estado, o null si el tablero no lo incluye.
function boardStageFor(statusId, statusName, boardColumnMap) {
  if (!boardColumnMap) return null;
  if (statusId && boardColumnMap.byId?.[String(statusId)]) {
    return boardColumnMap.byId[String(statusId)].stage;
  }
  const lowerName = String(statusName || "").toLowerCase();
  if (lowerName && boardColumnMap.byName?.[lowerName]) {
    return boardColumnMap.byName[lowerName].stage;
  }
  return null;
}

function classifyStage(statusId, statusName, boardColumnMap = null) {
  return (
    boardStageFor(statusId, statusName, boardColumnMap) || classifyColumnName(statusName) || "todo"
  );
}

function buildBoardColumnMap(columns = [], allStatuses = []) {
  const statusNameById = new Map();
  for (const st of allStatuses || []) {
    if (st?.id && st?.name) {
      statusNameById.set(String(st.id), st.name);
    }
  }

  const byId = {};
  const byName = {};
  const columnNames = [];
  const columnDetails = [];

  for (const col of columns || []) {
    const colName = col?.name || "";
    if (colName) columnNames.push(colName);
    const stage = classifyColumnName(colName) || "todo";
    const statusNames = [];
    for (const st of col?.statuses || []) {
      const id = String(st?.id || "");
      if (!id) continue;
      const entry = { columnName: colName, stage };
      byId[id] = entry;
      const resolvedName = statusNameById.get(id);
      if (resolvedName) {
        byName[resolvedName.toLowerCase()] = entry;
        statusNames.push(resolvedName);
      }
    }
    if (colName) {
      columnDetails.push({
        name: colName,
        stage,
        autoStage: autoClassifyColumnName(colName) || "todo",
        statuses: statusNames
      });
    }
  }

  return { byId, byName, columnNames, columns: columnDetails };
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function analyzeIssueChangelog(
  issue,
  { boardColumnMap = null, now = Date.now(), keepTransitions = false } = {}
) {
  const currentStage = classifyStage(issue.statusId, issue.status, boardColumnMap);
  const createdMs = issue.created ? Date.parse(issue.created) : NaN;
  const histories = Array.isArray(issue.changelogHistories) ? issue.changelogHistories : [];

  const statusChanges = [];
  for (const history of histories) {
    const atMs = history?.created ? Date.parse(history.created) : NaN;
    if (Number.isNaN(atMs)) continue;
    const author = history.author?.displayName || "Desconocido";
    const authorAccountId = history.author?.accountId || null;
    for (const item of history.items || []) {
      if (item?.field === "status") {
        statusChanges.push({
          at: history.created,
          atMs,
          by: author,
          byAccountId: authorAccountId,
          fromId: item.from || null,
          fromStatus: item.fromString || "",
          toId: item.to || null,
          toStatus: item.toString || ""
        });
      }
    }
  }

  statusChanges.sort((a, b) => a.atMs - b.atMs);

  const stageMs = { todo: 0, dev: 0, blocked: 0, qa: 0, done: 0 };
  const returnEvents = [];
  let firstDevMs = null;
  let completedMs = null;
  let reachedQaOrDone = currentStage === "qa" || currentStage === "done";

  if (statusChanges.length > 0) {
    let prevMs = !Number.isNaN(createdMs) ? Math.min(createdMs, statusChanges[0].atMs) : statusChanges[0].atMs;
    let prevStage = classifyStage(statusChanges[0].fromId, statusChanges[0].fromStatus, boardColumnMap);

    for (const change of statusChanges) {
      const delta = Math.max(0, change.atMs - prevMs);
      if (stageMs[prevStage] !== undefined) {
        stageMs[prevStage] += delta;
      }

      const fromStage = classifyStage(change.fromId, change.fromStatus, boardColumnMap);
      const toStage = classifyStage(change.toId, change.toStatus, boardColumnMap);

      if (toStage === "dev" && firstDevMs === null) {
        firstDevMs = change.atMs;
      }
      if (toStage === "qa" || toStage === "done") {
        reachedQaOrDone = true;
      }
      if (toStage === "done") {
        completedMs = change.atMs;
      }

      // Detect quality bounce-back (Inspection/Testing/QA or Done -> In Progress/Fixing)
      if ((fromStage === "qa" || fromStage === "done") && toStage === "dev") {
        returnEvents.push({
          fromStatus: change.fromStatus,
          toStatus: change.toStatus,
          fromStage,
          toStage,
          at: change.at,
          by: change.by,
          byAccountId: change.byAccountId
        });
      }

      prevStage = toStage;
      prevMs = change.atMs;
    }

    // Add remaining time up to now (only if not done)
    if (prevStage !== "done") {
      const tail = Math.max(0, now - prevMs);
      if (stageMs[prevStage] !== undefined) {
        stageMs[prevStage] += tail;
      }
    }
  } else if (!Number.isNaN(createdMs) && currentStage !== "done") {
    stageMs[currentStage] += Math.max(0, now - createdMs);
  }

  const MS_PER_DAY = 1000 * 60 * 60 * 24;
  const devDays = round1(stageMs.dev / MS_PER_DAY);
  const qaDays = round1(stageMs.qa / MS_PER_DAY);
  const blockedDays = round1(stageMs.blocked / MS_PER_DAY);

  let cycleTimeDays = null;
  if (currentStage === "done") {
    if (firstDevMs !== null && completedMs !== null && completedMs >= firstDevMs) {
      cycleTimeDays = round1((completedMs - firstDevMs) / MS_PER_DAY);
    } else {
      const activeSum = (stageMs.dev + stageMs.blocked + stageMs.qa) / MS_PER_DAY;
      if (activeSum > 0) {
        cycleTimeDays = round1(activeSum);
      }
    }
  }

  const lastTransitionMs =
    statusChanges.length > 0
      ? statusChanges[statusChanges.length - 1].atMs
      : !Number.isNaN(createdMs)
        ? createdMs
        : null;

  const agingDays =
    currentStage !== "done" && currentStage !== "todo" && lastTransitionMs !== null
      ? round1(Math.max(0, now - lastTransitionMs) / MS_PER_DAY)
      : 0;

  return {
    key: issue.key,
    summary: issue.summary || "",
    status: issue.status || "",
    stage: currentStage,
    // Si el tablero ubica el estado en una columna, manda el tablero (p. ej. "Progress Done" no es Hecho)
    done: boardStageFor(issue.statusId, issue.status, boardColumnMap)
      ? currentStage === "done"
      : currentStage === "done" || isDoneStatus(issue.status),
    issueType: issue.issueType || "",
    priority: issue.priority || "",
    storyPoints: issue.storyPoints ?? null,
    flagged: Boolean(issue.flagged),
    assignee: issue.assignee || "Sin asignar",
    assigneeAccountId: issue.assigneeAccountId || null,
    updated: issue.updated || null,
    browseUrl: issue.browseUrl || null,
    returnCount: returnEvents.length,
    returnEvents,
    reachedQaOrDone,
    devDays,
    qaDays,
    blockedDays,
    cycleTimeDays,
    agingDays,
    carryOver: Boolean(issue.carryOver),
    ...(keepTransitions
      ? {
          statusChanges: statusChanges.map((change) => ({
            at: change.at,
            by: change.by,
            byAccountId: change.byAccountId,
            fromStatus: change.fromStatus,
            toStatus: change.toStatus,
            toStage: classifyStage(change.toId, change.toStatus, boardColumnMap)
          }))
        }
      : {})
  };
}

function matchesUser(issue, user) {
  if (!user) return false;
  if (user.accountId && issue.assigneeAccountId) {
    return issue.assigneeAccountId === user.accountId;
  }
  if (user.displayName && issue.assignee) {
    return issue.assignee.toLowerCase() === user.displayName.toLowerCase();
  }
  return false;
}

function summarizeIssues(issues) {
  let totalPoints = 0;
  let completedPoints = 0;
  let completedCount = 0;
  let openBugs = 0;
  let totalBugs = 0;
  let returnedIssuesCount = 0;
  let totalReturnEvents = 0;
  let ftrEligible = 0;
  let ftrPassed = 0;
  let carryOverCount = 0;
  let carryOverPoints = 0;

  const cycleSamples = [];
  const devSamples = [];
  const qaSamples = [];
  const blockedSamples = [];

  const statusMap = new Map();
  const typeMap = new Map();

  for (const issue of issues) {
    const pts = toPoints(issue.storyPoints);
    const done = issue.done !== undefined ? Boolean(issue.done) : isDoneStatus(issue.status);
    totalPoints += pts;
    if (done) {
      completedCount += 1;
      completedPoints += pts;
    }

    if (isBugType(issue.issueType)) {
      totalBugs += 1;
      if (!done) openBugs += 1;
    }

    const isStory = isStoryType(issue.issueType);
    const rCount = Number(issue.returnCount || 0);
    if (isStory && rCount > 0) {
      returnedIssuesCount += 1;
      totalReturnEvents += rCount;
    }

    if (isStory && (done || issue.reachedQaOrDone)) {
      ftrEligible += 1;
      if (rCount === 0) ftrPassed += 1;
    }

    if (issue.carryOver) {
      carryOverCount += 1;
      carryOverPoints += pts;
    }

    if (typeof issue.cycleTimeDays === "number" && Number.isFinite(issue.cycleTimeDays)) {
      cycleSamples.push(issue.cycleTimeDays);
    }
    if (typeof issue.devDays === "number" && issue.devDays > 0) devSamples.push(issue.devDays);
    if (typeof issue.qaDays === "number" && issue.qaDays > 0) qaSamples.push(issue.qaDays);
    if (typeof issue.blockedDays === "number" && issue.blockedDays > 0) {
      blockedSamples.push(issue.blockedDays);
    }

    const statusKey = issue.status || "Sin estado";
    const statusBucket = statusMap.get(statusKey) || { name: statusKey, count: 0, points: 0, done };
    statusBucket.count += 1;
    statusBucket.points += pts;
    statusMap.set(statusKey, statusBucket);

    const typeKey = isBugType(issue.issueType)
      ? "Bugs"
      : isStoryType(issue.issueType)
        ? "Historias"
        : isTaskType(issue.issueType)
          ? "Tasks"
          : issue.issueType || "Otros";
    const typeBucket = typeMap.get(typeKey) || { name: typeKey, count: 0, points: 0 };
    typeBucket.count += 1;
    typeBucket.points += pts;
    typeMap.set(typeKey, typeBucket);
  }

  const avg = (arr) => (arr.length ? round1(arr.reduce((a, b) => a + b, 0) / arr.length) : 0);

  const totalCount = issues.length;
  const completionRate = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const pointsCompletionRate =
    totalPoints > 0 ? Math.round((completedPoints / totalPoints) * 100) : completionRate;
  const firstTimeRightRate =
    ftrEligible > 0 ? Math.round((ftrPassed / ftrEligible) * 100) : 100;

  return {
    totalCount,
    completedCount,
    remainingCount: totalCount - completedCount,
    totalPoints,
    completedPoints,
    remainingPoints: Math.max(0, totalPoints - completedPoints),
    completionRate,
    pointsCompletionRate,
    totalBugs,
    openBugs,
    returnedIssuesCount,
    totalReturnEvents,
    firstTimeRightRate,
    ftrEligible,
    carryOverCount,
    carryOverPoints,
    avgCycleTimeDays: avg(cycleSamples),
    avgDevDays: avg(devSamples),
    avgQaDays: avg(qaSamples),
    avgBlockedDays: avg(blockedSamples),
    byStatus: [...statusMap.values()].sort((a, b) => b.count - a.count),
    byType: [...typeMap.values()].sort((a, b) => b.count - a.count)
  };
}

function buildSprintMetricsPayload({ user, boardColumns = [], sprintEntries }) {
  const assigneeMap = new Map();
  let previousUnfinishedKeys = new Set();

  const history = sprintEntries.map(({ sprint, issues }) => {
    const annotatedIssues = issues.map((issue) => {
      const carryOver = Boolean(issue.carryOver) || previousUnfinishedKeys.has(issue.key);
      const item = { ...issue, carryOver };
      if (item.assignee && item.assignee !== "Sin asignar") {
        const key = item.assigneeAccountId || item.assignee;
        if (!assigneeMap.has(key)) {
          assigneeMap.set(key, {
            key: item.assignee,
            displayName: item.assignee,
            accountId: item.assigneeAccountId || null
          });
        }
      }
      return item;
    });

    previousUnfinishedKeys = new Set(
      annotatedIssues
        .filter((i) => !(i.done !== undefined ? i.done : isDoneStatus(i.status)))
        .map((i) => i.key)
    );

    const team = summarizeIssues(annotatedIssues);
    const me = summarizeIssues(annotatedIssues.filter((issue) => matchesUser(issue, user)));
    return {
      sprint: {
        id: sprint.id,
        name: sprint.name,
        state: sprint.state,
        startDate: sprint.startDate || null,
        endDate: sprint.endDate || null
      },
      issues: annotatedIssues,
      team,
      me
    };
  });

  const activeEntry =
    history.find((entry) => entry.sprint.state === "active") || history[history.length - 1] || null;

  const assignees = [...assigneeMap.values()].sort((a, b) =>
    a.displayName.localeCompare(b.displayName)
  );

  return {
    generatedAt: new Date().toISOString(),
    boardColumns,
    user: user
      ? {
          accountId: user.accountId || null,
          displayName: user.displayName || null,
          email: user.emailAddress || null
        }
      : null,
    assignees,
    active: activeEntry,
    history
  };
}

function normalizeTransitionLabel(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function mapJiraTransitions(rawTransitions = []) {
  if (!Array.isArray(rawTransitions)) return [];
  return rawTransitions
    .filter((item) => item && item.id !== undefined && item.id !== null)
    .map((item) => {
      const fields = item.fields && typeof item.fields === "object" ? Object.values(item.fields) : [];
      const requiredFields = fields
        .filter((field) => field && field.required && !field.hasDefaultValue)
        .map((field) => String(field.name || "Campo obligatorio"));
      return {
        id: String(item.id),
        name: String(item.name || ""),
        toStatus: String(item.to?.name || item.name || ""),
        toStatusId: item.to?.id ? String(item.to.id) : null,
        requiredFields
      };
    });
}

function findMatchingTransition(transitions = [], targetStatus) {
  const target = normalizeTransitionLabel(targetStatus);
  if (!target || !Array.isArray(transitions)) return null;
  return (
    transitions.find((item) => normalizeTransitionLabel(item.toStatus) === target) ||
    transitions.find((item) => normalizeTransitionLabel(item.name) === target) ||
    null
  );
}

function findCustomFieldIds(fields = []) {
  if (!Array.isArray(fields)) {
    return { storyPointsFieldId: null, flaggedFieldId: null };
  }
  const storyPoints = fields.find((field) => {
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

  const flagged =
    fields.find((field) => {
      if (!field?.id?.startsWith("customfield_")) return false;
      const name = (field.name || "").toLowerCase();
      const custom = (field.schema?.custom || "").toLowerCase();
      const clauses = Array.isArray(field.clauseNames)
        ? field.clauseNames.map((c) => String(c).toLowerCase())
        : [];
      return (
        custom.includes("multicheckboxes") &&
        (name === "flagged" || clauses.includes("flagged"))
      );
    }) ||
    fields.find((field) => {
      if (!field?.id?.startsWith("customfield_")) return false;
      return (field.name || "").toLowerCase() === "flagged";
    });

  return {
    storyPointsFieldId: storyPoints?.id || null,
    flaggedFieldId: flagged?.id || null
  };
}

function isFlaggedFieldValue(raw) {
  return Array.isArray(raw) && raw.length > 0;
}

/** Convierte texto plano en Atlassian Document Format (ADF) para comentarios de Jira REST v3. */
function textToAdf(text) {
  const normalized = String(text || "").replace(/\r\n/g, "\n").trim();
  const paragraphs = normalized.split(/\n{2,}/).filter((part) => part.trim().length > 0);
  const content = paragraphs.map((paragraph) => {
    const lines = paragraph.split("\n");
    const inline = [];
    lines.forEach((line, index) => {
      if (index > 0) inline.push({ type: "hardBreak" });
      if (line.length > 0) inline.push({ type: "text", text: line });
    });
    return {
      type: "paragraph",
      content: inline.length ? inline : [{ type: "text", text: "" }]
    };
  });
  return {
    type: "doc",
    version: 1,
    content: content.length ? content : [{ type: "paragraph", content: [] }]
  };
}

module.exports = {
  analyzeIssueChangelog,
  autoClassifyColumnName,
  classifyColumnName,
  setColumnStageOverrides,
  buildBoardColumnMap,
  buildSprintMetricsPayload,
  classifyStage,
  findCustomFieldIds,
  findMatchingTransition,
  isDoneStatus,
  isFlaggedFieldValue,
  isStoryType,
  mapJiraTransitions,
  matchesUser,
  summarizeIssues,
  textToAdf
};
