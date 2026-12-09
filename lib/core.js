function priorityRank(priority) {
  const map = { urgent: 0, high: 1, medium: 2, low: 3 };
  return map[priority] ?? 4;
}

function isOverdue(task, today = new Date()) {
  if (!task.dueDate || task.status === "done") {
    return false;
  }
  const day = today.toISOString().slice(0, 10);
  return task.dueDate < day;
}

function sortTasks(tasks, today = new Date()) {
  return [...tasks].sort((a, b) => {
    const overdueA = isOverdue(a, today) ? 0 : 1;
    const overdueB = isOverdue(b, today) ? 0 : 1;
    if (overdueA !== overdueB) {
      return overdueA - overdueB;
    }

    const prio = priorityRank(a.priority) - priorityRank(b.priority);
    if (prio !== 0) {
      return prio;
    }

    const dueA = a.dueDate || "9999-12-31";
    const dueB = b.dueDate || "9999-12-31";
    if (dueA !== dueB) {
      return dueA < dueB ? -1 : 1;
    }

    const createdA = a.createdAt || "";
    const createdB = b.createdAt || "";
    return createdA.localeCompare(createdB);
  });
}

function extractPlaceholders(template) {
  const matches = template.match(/\{\{([a-zA-Z0-9_-]+)\}\}/g) || [];
  return [...new Set(matches.map((item) => item.slice(2, -2)))];
}

function applyPlaceholders(template, values) {
  return template.replace(/\{\{([a-zA-Z0-9_-]+)\}\}/g, (_, key) => {
    return values[key] ?? `{{${key}}}`;
  });
}

module.exports = {
  applyPlaceholders,
  extractPlaceholders,
  isOverdue,
  priorityRank,
  sortTasks
};
