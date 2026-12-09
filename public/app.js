const state = {
  data: { tasks: [], vault: [], tags: [] },
  view: "tasks:operational-today",
  selected: null,
  draft: null,
  search: "",
  jira: {
    loaded: false,
    loading: false,
    error: null,
    sprint: null,
    issues: [],
    assigneeFilter: "all",
    issueTypeFilter: "all",
    details: {}
  }
};

const refs = {
  closeDetailBtn: document.getElementById("closeDetailBtn"),
  detailForm: document.getElementById("detailForm"),
  detailTitle: document.getElementById("detailTitle"),
  editorResizer: document.getElementById("editorResizer"),
  emptyDetail: document.getElementById("emptyDetail"),
  importFile: document.getElementById("importFile"),
  listCount: document.getElementById("listCount"),
  listPanel: document.getElementById("listPanel"),
  listTitle: document.getElementById("listTitle"),
  quickFilters: document.getElementById("quickFilters"),
  refreshSprintBtn: document.getElementById("refreshSprintBtn"),
  searchInput: document.getElementById("searchInput"),
  themeToggleBtn: document.getElementById("themeToggleBtn"),
  toastContainer: document.getElementById("toastContainer")
};

const TASK_TITLES = {
  "operational-today": "Operativas · Hoy",
  "operational-overdue": "Operativas · Atrasadas",
  "operational-priority": "Operativas · Por prioridad",
  "operational-all": "Operativas · Todas",
  "operational-done": "Operativas · Hechas"
};

const VAULT_TITLES = {
  favorites: "Bóveda · Favoritos",
  all: "Bóveda · Todas",
  link: "Bóveda · Enlaces",
  access: "Bóveda · Accesos",
  runbook: "Bóveda · Pasos",
  command: "Bóveda · Comandos",
  note: "Bóveda · Notas"
};

const TASK_QUICK_FILTERS = [
  { view: "tasks:operational-today", label: "Hoy" },
  { view: "tasks:operational-overdue", label: "Atrasadas" },
  { view: "tasks:operational-priority", label: "Prioridad" },
  { view: "tasks:operational-all", label: "Todas" },
  { view: "tasks:operational-done", label: "Hechas" }
];

const VAULT_QUICK_FILTERS = [
  { view: "vault:all", label: "Todas" },
  { view: "vault:favorites", label: "Favoritos" },
  { view: "vault:link", label: "Enlaces" },
  { view: "vault:access", label: "Accesos" },
  { view: "vault:runbook", label: "Pasos" },
  { view: "vault:command", label: "Comandos" },
  { view: "vault:note", label: "Notas" }
];

const STATUS_LABELS = {
  todo: "Pendiente",
  doing: "En curso",
  blocked: "Bloqueada",
  done: "Hecha"
};

const PRIORITY_LABELS = {
  urgent: "Urgente",
  high: "Alta",
  medium: "Media",
  low: "Baja"
};

const VAULT_TYPE_LABELS = {
  link: "Enlace",
  access: "Acceso",
  runbook: "Pasos",
  command: "Comando",
  note: "Nota"
};

let activeDatePickerCleanup = null;
let activeResizerCleanup = null;
let activeJiraFiltersCleanup = null;

function showToast(message, variant = "info") {
  if (!refs.toastContainer) return;
  const toast = document.createElement("div");
  toast.className = `toast is-${variant}`;
  toast.innerHTML = `<span class="toast-dot" aria-hidden="true"></span><span>${escapeHtml(message)}</span>`;
  refs.toastContainer.appendChild(toast);
  window.setTimeout(() => {
    toast.classList.add("is-leaving");
    window.setTimeout(() => toast.remove(), 200);
  }, 2600);
}

function initTheme() {
  const STORAGE_KEY = "task-vault-theme";
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === "light" || saved === "dark") {
    document.documentElement.dataset.theme = saved;
  }

  const getCurrentTheme = () => {
    const explicit = document.documentElement.dataset.theme;
    if (explicit === "light" || explicit === "dark") return explicit;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  };

  refs.themeToggleBtn?.addEventListener("click", () => {
    const next = getCurrentTheme() === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem(STORAGE_KEY, next);
    showToast(next === "dark" ? "Tema oscuro activado" : "Tema claro activado");
  });
}

function setupEditorResizer() {
  activeResizerCleanup?.();

  const resizer = refs.editorResizer;
  if (!resizer) return;

  const rootStyle = document.documentElement.style;
  const layout = document.querySelector(".layout");
  const STORAGE_KEY = "task-vault-editor-width";
  const defaultWidth = 360;
  const minWidth = 300;
  const maxWidth = 720;
  const minListWidth = 340;
  const sidebarWidth = 236;
  const resizerWidth = 8;

  const clampWidth = (value) => {
    const layoutWidth = layout?.clientWidth || window.innerWidth;
    const byContainer = layoutWidth - sidebarWidth - resizerWidth - minListWidth;
    const effectiveMax = Math.max(minWidth, Math.min(maxWidth, byContainer));
    return Math.min(effectiveMax, Math.max(minWidth, value));
  };

  const setWidth = (value) => {
    const width = clampWidth(value);
    rootStyle.setProperty("--editor-width", `${width}px`);
    localStorage.setItem(STORAGE_KEY, String(width));
  };

  const persisted = Number(localStorage.getItem(STORAGE_KEY));
  if (Number.isFinite(persisted) && persisted > 0) {
    setWidth(persisted);
  } else {
    setWidth(defaultWidth);
  }

  const onPointerDown = (event) => {
    if (window.matchMedia("(max-width: 1000px)").matches) {
      return;
    }
    event.preventDefault();
    document.body.classList.add("is-resizing");
    const startX = event.clientX;
    const current = getComputedStyle(document.documentElement)
      .getPropertyValue("--editor-width")
      .trim();
    const startWidth = Number.parseInt(current, 10) || defaultWidth;

    const onPointerMove = (moveEvent) => {
      const delta = startX - moveEvent.clientX;
      setWidth(startWidth + delta);
    };

    const onPointerUp = () => {
      document.body.classList.remove("is-resizing");
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  const onDoubleClick = () => setWidth(defaultWidth);

  resizer.addEventListener("pointerdown", onPointerDown);
  resizer.addEventListener("dblclick", onDoubleClick);

  activeResizerCleanup = () => {
    resizer.removeEventListener("pointerdown", onPointerDown);
    resizer.removeEventListener("dblclick", onDoubleClick);
    activeResizerCleanup = null;
  };
}

function todayString() {
  return new Date().toISOString().slice(0, 10);
}

function parseIsoDate(value) {
  if (!value) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day);
}

function toIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatDueDateLabel(value) {
  if (!value) return "Sin fecha";
  const parsed = parseIsoDate(value);
  if (!parsed) return value;
  return parsed.toLocaleDateString("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    weekday: "short"
  });
}

function formatShortDate(value) {
  if (!value) return "Sin fecha";
  const parsed = parseIsoDate(value);
  if (!parsed) return value;
  const today = todayString();
  if (value === today) return "Hoy";
  return parsed.toLocaleDateString("es-ES", {
    day: "2-digit",
    month: "short"
  });
}

function getInitials(name) {
  if (!name || name === "Sin asignar") return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getTaskPriorityRank(priority) {
  return { urgent: 0, high: 1, medium: 2, low: 3 }[priority] ?? 4;
}

function getTaskPrioritySignal(priority) {
  if (priority === "urgent" || priority === "high") return "high";
  if (priority === "medium") return "medium";
  if (priority === "low") return "low";
  return "unknown";
}

function getJiraPriorityRank(priority) {
  const value = (priority || "").toLowerCase();
  if (["must", "highest", "critical", "blocker", "alta"].includes(value)) return 0;
  if (["high", "major"].includes(value)) return 1;
  if (["medium", "media"].includes(value)) return 2;
  if (["low", "bajo", "minor", "lowest"].includes(value)) return 3;
  return 4;
}

function getJiraPrioritySignal(priority) {
  const rank = getJiraPriorityRank(priority);
  if (rank <= 1) return "high";
  if (rank === 2) return "medium";
  if (rank === 3) return "low";
  return "unknown";
}

function getJiraTypeCategory(issueType) {
  const value = (issueType || "").toLowerCase();
  if (value.includes("bug") || value.includes("defecto")) return "bug";
  if (value.includes("story") || value.includes("historia")) return "story";
  if (value.includes("task") || value.includes("tarea")) return "task";
  return "other";
}

function getJiraStatusCategory(status) {
  const value = (status || "").toLowerCase();
  if (["done", "closed", "resolved", "completado", "terminado"].some((k) => value.includes(k))) {
    return "done";
  }
  if (["progress", "fixing", "review", "testing", "curso"].some((k) => value.includes(k))) {
    return "progress";
  }
  if (["waiting", "blocked", "dependency", "bloqueado", "espera"].some((k) => value.includes(k))) {
    return "waiting";
  }
  return "todo";
}

function getStoryPointsValue(storyPoints) {
  if (storyPoints === null || storyPoints === undefined || storyPoints === "") return null;
  const parsed = Number(storyPoints);
  return Number.isFinite(parsed) ? parsed : null;
}

function sortJiraIssues(issues) {
  return [...issues].sort((a, b) => {
    const priority = getJiraPriorityRank(a.priority) - getJiraPriorityRank(b.priority);
    if (priority !== 0) return priority;
    const pointsA = getStoryPointsValue(a.storyPoints);
    const pointsB = getStoryPointsValue(b.storyPoints);
    if (pointsA !== pointsB) {
      if (pointsA === null) return 1;
      if (pointsB === null) return -1;
      return pointsB - pointsA;
    }
    return (a.updated || "").localeCompare(b.updated || "") * -1;
  });
}

function sortTasks(tasks) {
  const today = todayString();
  return [...tasks].sort((a, b) => {
    const overdueA = a.status !== "done" && a.dueDate && a.dueDate < today ? 0 : 1;
    const overdueB = b.status !== "done" && b.dueDate && b.dueDate < today ? 0 : 1;
    if (overdueA !== overdueB) return overdueA - overdueB;
    const prio = getTaskPriorityRank(a.priority) - getTaskPriorityRank(b.priority);
    if (prio !== 0) return prio;
    const dueA = a.dueDate || "9999-12-31";
    const dueB = b.dueDate || "9999-12-31";
    if (dueA !== dueB) return dueA < dueB ? -1 : 1;
    return (a.createdAt || "").localeCompare(b.createdAt || "");
  });
}

function applySearch(items, getter) {
  if (!state.search.trim()) return items;
  const query = state.search.toLowerCase();
  return items.filter((item) => getter(item).toLowerCase().includes(query));
}

function getTaskText(item) {
  return `${item.title} ${item.notes || ""} ${(item.tags || []).join(" ")} ${item.project || ""} ${item.jiraIssueKey || ""}`;
}

function getVaultText(item) {
  return `${item.title} ${item.content || ""} ${(item.tags || []).join(" ")} ${item.type}`;
}

function getJiraIssueText(item) {
  return `${item.key} ${item.summary || ""} ${item.status || ""} ${item.assignee || ""}`;
}

function getFilteredJiraIssues() {
  return state.jira.issues.filter((issue) => {
    let assigneeMatch = true;
    if (state.jira.assigneeFilter === "__unassigned__") {
      assigneeMatch = !issue.assignee || issue.assignee === "Sin asignar";
    } else if (state.jira.assigneeFilter !== "all") {
      assigneeMatch = issue.assignee === state.jira.assigneeFilter;
    }

    let typeMatch = true;
    const type = (issue.issueType || "").toLowerCase();
    if (state.jira.issueTypeFilter === "story") {
      typeMatch = type.includes("story") || type.includes("historia");
    } else if (state.jira.issueTypeFilter === "task") {
      typeMatch = type.includes("task") || type.includes("tarea");
    } else if (state.jira.issueTypeFilter === "bug") {
      typeMatch = type.includes("bug") || type.includes("defecto");
    }
    return assigneeMatch && typeMatch;
  });
}

function escapeHtml(text) {
  const value = String(text ?? "");
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function safeUrl(href) {
  if (typeof href !== "string") return null;
  const trimmed = href.trim();
  if (/^https?:\/\//i.test(trimmed) || /^mailto:/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function renderAdfNode(node) {
  if (!node || typeof node !== "object") return "";
  if (node.type === "text") {
    let html = escapeHtml(node.text || "");
    const marks = Array.isArray(node.marks) ? node.marks : [];
    for (const mark of marks) {
      if (mark.type === "strong") html = `<strong>${html}</strong>`;
      else if (mark.type === "em") html = `<em>${html}</em>`;
      else if (mark.type === "code") html = `<code>${html}</code>`;
      else if (mark.type === "strike") html = `<s>${html}</s>`;
      else if (mark.type === "link") {
        const href = safeUrl(mark.attrs?.href);
        if (href) {
          html = `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${html}</a>`;
        }
      }
    }
    return html;
  }
  if (node.type === "hardBreak") return "<br />";
  if (node.type === "mention") return `<strong>${escapeHtml(node.attrs?.text || "@usuario")}</strong>`;
  if (node.type === "inlineCard") {
    const href = safeUrl(node.attrs?.url);
    return href
      ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(href)}</a>`
      : "";
  }

  const inner = (node.content || []).map(renderAdfNode).join("");
  if (node.type === "paragraph") return inner.trim() ? `<p>${inner}</p>` : "";
  if (node.type === "heading") {
    const level = Math.min(4, Math.max(1, Number(node.attrs?.level) || 3));
    return `<h${level}>${inner}</h${level}>`;
  }
  if (node.type === "bulletList") return `<ul>${inner}</ul>`;
  if (node.type === "orderedList") return `<ol>${inner}</ol>`;
  if (node.type === "listItem") return `<li>${inner}</li>`;
  if (node.type === "codeBlock") return `<pre><code>${inner}</code></pre>`;
  if (node.type === "blockquote") return `<blockquote>${inner}</blockquote>`;
  if (node.type === "rule") return "<hr />";
  return inner;
}

function adfToHtml(value) {
  if (!value) return `<p class="secondary">Sin descripción.</p>`;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return `<p class="secondary">Sin descripción.</p>`;
    return trimmed
      .split(/\n{2,}/)
      .map((para) => `<p>${escapeHtml(para).replaceAll("\n", "<br />")}</p>`)
      .join("");
  }
  if (typeof value !== "object") {
    return `<p class="secondary">Sin descripción.</p>`;
  }
  const rendered = renderAdfNode(value).trim();
  return rendered || `<p class="secondary">Sin descripción.</p>`;
}

function getOperationalTasks() {
  return state.data.tasks.filter((item) => (item.workType || "operativa") === "operativa");
}

function getTaskList(mode, applyQuery = true) {
  const today = todayString();
  let items = getOperationalTasks();
  if (mode === "operational-today") {
    items = items.filter(
      (item) =>
        item.status !== "done" &&
        ((item.dueDate && item.dueDate <= today) || (!item.dueDate && item.priority === "urgent"))
    );
  } else if (mode === "operational-overdue") {
    items = items.filter((item) => item.status !== "done" && item.dueDate && item.dueDate < today);
  } else if (mode === "operational-done") {
    items = items.filter((item) => item.status === "done");
  } else if (mode === "operational-priority") {
    items = items.filter((item) => item.status !== "done");
  } else {
    items = items.filter((item) => item.status !== "done");
  }
  return sortTasks(applyQuery ? applySearch(items, getTaskText) : items);
}

function getVaultList(mode, applyQuery = true) {
  let items = state.data.vault;
  if (mode === "favorites") {
    items = items.filter((item) => item.favorite);
  } else if (mode !== "all") {
    items = items.filter((item) => item.type === mode);
  }
  if (applyQuery) {
    items = applySearch(items, getVaultText);
  }
  return [...items].sort((a, b) => {
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    return (b.lastUsedAt || "").localeCompare(a.lastUsedAt || "");
  });
}

function getGlobalSearchResults() {
  const tasks = applySearch(state.data.tasks, getTaskText).map((item) => ({ kind: "task", item }));
  const vault = applySearch(state.data.vault, getVaultText).map((item) => ({ kind: "vault", item }));
  const jira = applySearch(state.jira.issues, getJiraIssueText).map((item) => ({ kind: "jira", item }));
  return [...tasks, ...vault, ...jira];
}

function parseTags(value) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const payload = await response.json();
      if (payload.error) message = payload.error;
    } catch {}
    throw new Error(message);
  }
  if (response.status === 204) return null;
  return response.json();
}

async function loadData() {
  const payload = await api("/api/data");
  state.data = payload;
  render();
}

async function loadJiraSprint(force = false) {
  if (state.jira.loading) return;
  if (state.jira.loaded && !force) return;
  state.jira.loading = true;
  state.jira.error = null;
  render();
  try {
    const payload = await api("/api/jira/sprint");
    state.jira.loaded = true;
    state.jira.sprint = payload.sprint;
    state.jira.issues = sortJiraIssues(payload.issues || []);
    const assigneeExists =
      state.jira.assigneeFilter === "all" ||
      state.jira.assigneeFilter === "__unassigned__" ||
      state.jira.issues.some((issue) => issue.assignee === state.jira.assigneeFilter);
    if (!assigneeExists) {
      state.jira.assigneeFilter = "all";
    }
    if (force) {
      showToast("Sprint actualizado desde Jira", "success");
    }
  } catch (error) {
    state.jira.loaded = true;
    state.jira.error = error.message;
    state.jira.sprint = null;
    state.jira.issues = [];
    if (force) {
      showToast(`Error al consultar Jira: ${error.message}`, "error");
    }
  } finally {
    state.jira.loading = false;
    render();
  }
}

async function loadJiraIssueDetail(issueKey) {
  if (state.jira.details[issueKey]) {
    return state.jira.details[issueKey];
  }
  const detail = await api(`/api/jira/issue/${encodeURIComponent(issueKey)}`);
  state.jira.details[issueKey] = detail;
  return detail;
}

async function toggleTaskStatus(item) {
  const nextStatus = item.status === "done" ? "todo" : "done";
  await api(`/api/tasks/${item.id}`, {
    method: "PUT",
    body: JSON.stringify({ ...item, status: nextStatus })
  });
  if (state.selected?.kind === "task" && state.selected.id === item.id) {
    state.selected = { kind: "task", id: item.id };
  }
  showToast(nextStatus === "done" ? "Tarea marcada como hecha" : "Tarea reabierta", "success");
  await loadData();
}

async function deleteTask(item) {
  await api(`/api/tasks/${item.id}`, { method: "DELETE" });
  if (state.selected?.kind === "task" && state.selected.id === item.id) {
    state.selected = null;
    state.draft = null;
  }
  showToast("Tarea eliminada", "info");
  await loadData();
}

function updateNavCounts() {
  const counts = {
    "tasks:operational-today": getTaskList("operational-today", false).length,
    "tasks:operational-overdue": getTaskList("operational-overdue", false).length,
    "tasks:operational-priority": getTaskList("operational-priority", false).length,
    "tasks:operational-all": getTaskList("operational-all", false).length,
    "tasks:operational-done": getTaskList("operational-done", false).length,
    "jira:sprint": state.jira.loaded ? state.jira.issues.length : "—",
    "vault:all": getVaultList("all", false).length,
    "vault:favorites": getVaultList("favorites", false).length,
    "vault:link": getVaultList("link", false).length,
    "vault:access": getVaultList("access", false).length,
    "vault:runbook": getVaultList("runbook", false).length,
    "vault:command": getVaultList("command", false).length,
    "vault:note": getVaultList("note", false).length
  };
  document.querySelectorAll("[data-count-for]").forEach((el) => {
    const key = el.dataset.countFor;
    const val = counts[key];
    if (val === undefined) return;
    el.textContent = String(val);
    el.classList.toggle("has-items", typeof val === "number" && val > 0);
  });
}

function fillTaskNode(node, item) {
  const today = todayString();
  const level = getTaskPrioritySignal(item.priority);
  node.dataset.accent = level;
  node.classList.toggle("is-completed", item.status === "done");
  node.querySelector(".title").textContent = item.title;

  const pr = node.querySelector(".priority");
  pr.textContent = PRIORITY_LABELS[item.priority] || item.priority;
  pr.dataset.p = item.priority;

  const signal = node.querySelector(".priority-signal");
  signal.dataset.level = level;
  signal.title = `Prioridad ${PRIORITY_LABELS[item.priority] || item.priority || "sin definir"}`;

  const status = node.querySelector(".status");
  status.textContent = item.status === "done" ? "✓ Hecha" : STATUS_LABELS[item.status] || item.status;
  status.dataset.s = item.status;
  status.classList.toggle("is-done", item.status === "done");
  status.title = item.status === "done" ? "Marcar como pendiente" : "Marcar como hecha";
  status.onclick = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    await toggleTaskStatus(item);
  };

  const jiraChip = node.querySelector(".jira-chip");
  if (item.jiraIssueKey) {
    jiraChip.textContent = item.jiraIssueKey;
    jiraChip.classList.remove("hidden");
  } else {
    jiraChip.classList.add("hidden");
  }

  const projectEl = node.querySelector(".meta-project");
  if (item.project) {
    projectEl.textContent = item.project;
    projectEl.classList.remove("hidden");
  } else {
    projectEl.classList.add("hidden");
  }

  const dueEl = node.querySelector(".due");
  const isOverdue = item.status !== "done" && item.dueDate && item.dueDate < today;
  dueEl.textContent = isOverdue ? `Vencida · ${formatShortDate(item.dueDate)}` : formatShortDate(item.dueDate);
  dueEl.classList.toggle("is-overdue", Boolean(isOverdue));
}

function fillJiraNode(node, item) {
  const level = getJiraPrioritySignal(item.priority);
  node.dataset.accent = level;
  node.querySelector(".issue-key").textContent = item.key;
  node.querySelector(".title").textContent = item.summary || "";

  const issueTypeEl = node.querySelector(".issue-type");
  issueTypeEl.textContent = item.issueType || "Issue";
  issueTypeEl.dataset.type = getJiraTypeCategory(item.issueType);

  const statusEl = node.querySelector(".issue-status");
  statusEl.textContent = item.status || "Sin estado";
  statusEl.dataset.statusCat = getJiraStatusCategory(item.status);

  const assigneeName = item.assignee || "Sin asignar";
  node.querySelector(".due").textContent = assigneeName;
  node.querySelector(".assignee-avatar").textContent = getInitials(assigneeName);

  const storyPointsValue = getStoryPointsValue(item.storyPoints);
  const spEl = node.querySelector(".story-points");
  spEl.textContent = storyPointsValue === null ? "— SP" : `${storyPointsValue} SP`;

  const priorityBadge = node.querySelector(".jira-priority");
  priorityBadge.textContent = item.priority || "Sin prioridad";
  priorityBadge.dataset.level = level;

  const signal = node.querySelector(".priority-signal");
  signal.dataset.level = level;
  signal.title = `Prioridad ${item.priority || "sin definir"}`;
}

function fillVaultNode(node, item) {
  node.dataset.accent = "vault";
  node.querySelector(".title").textContent = item.title;
  node.querySelector(".type").textContent = VAULT_TYPE_LABELS[item.type] || item.type;

  const previewEl = node.querySelector(".vault-preview");
  const previewText = (item.meta?.url || item.content || "").replace(/\s+/g, " ").trim();
  if (previewText) {
    previewEl.textContent = previewText;
    previewEl.classList.remove("hidden");
  } else {
    previewEl.classList.add("hidden");
  }

  const tagsEl = node.querySelector(".tags");
  tagsEl.textContent = (item.tags || []).length ? item.tags.map((t) => `#${t}`).join("  ") : "Sin etiquetas";
  node.querySelector(".fav").style.visibility = item.favorite ? "visible" : "hidden";
}

function buildTaskRow(item, { active = false, onSelect }) {
  const row = document.createElement("div");
  row.className = "swipe-row";
  if (active) {
    row.classList.add("is-active");
  }

  const action = document.createElement("button");
  action.type = "button";
  action.className = "swipe-delete";
  action.textContent = "Eliminar";
  action.onclick = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    await deleteTask(item);
  };

  const node = document.getElementById("taskItemTpl").content.firstElementChild.cloneNode(true);
  node.classList.add("swipe-content");
  fillTaskNode(node, item);
  if (active) {
    node.classList.add("active");
  }
  node.onclick = () => {
    if (row.dataset.skipClick === "1") {
      row.dataset.skipClick = "0";
      return;
    }
    if (row.classList.contains("open")) {
      row.classList.remove("open");
      node.style.transform = "translateX(0px)";
      return;
    }
    onSelect();
  };

  let startX = 0;
  let startOffset = 0;
  let offset = 0;
  let moved = false;
  const maxReveal = 96;

  const setOffset = (value) => {
    offset = Math.max(-maxReveal, Math.min(0, value));
    node.style.transform = `translateX(${offset}px)`;
  };

  const onPointerMove = (event) => {
    const delta = event.clientX - startX;
    if (Math.abs(delta) > 4) {
      moved = true;
    }
    setOffset(startOffset + delta);
  };

  const onPointerUp = () => {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    if (!moved) return;
    row.dataset.skipClick = "1";
    if (offset <= -48) {
      row.classList.add("open");
      setOffset(-maxReveal);
    } else {
      row.classList.remove("open");
      setOffset(0);
    }
  };

  node.addEventListener("pointerdown", (event) => {
    if (event.target.closest(".status")) return;
    startX = event.clientX;
    startOffset = row.classList.contains("open") ? -maxReveal : 0;
    moved = false;
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  });

  row.appendChild(action);
  row.appendChild(node);
  return row;
}

function createEmptyListState({ title, copy, actions = [] }) {
  const box = document.createElement("div");
  box.className = "empty-list-state";
  box.innerHTML = `
    <div class="empty-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="9"/>
        <path d="m9 12 2 2 4-4"/>
      </svg>
    </div>
    <div class="empty-heading">${escapeHtml(title)}</div>
    <p class="empty-copy">${escapeHtml(copy)}</p>
  `;
  if (actions.length) {
    const bar = document.createElement("div");
    bar.className = "empty-actions";
    actions.forEach((act) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = act.primary ? "primary" : "secondary-btn";
      btn.textContent = act.label;
      btn.onclick = act.onClick;
      bar.appendChild(btn);
    });
    box.appendChild(bar);
  }
  return box;
}

function renderList() {
  refs.listPanel.innerHTML = "";
  const listFrag = document.createDocumentFragment();
  const [scope, mode] = state.view.split(":");
  refs.refreshSprintBtn.classList.toggle("hidden", !(scope === "jira" && !state.search.trim()));

  if (state.search.trim()) {
    refs.listTitle.textContent = `Búsqueda: "${state.search.trim()}"`;
    const all = getGlobalSearchResults();
    refs.listCount.textContent = `${all.length}`;
    if (!all.length) {
      listFrag.appendChild(
        createEmptyListState({
          title: "Sin coincidencias",
          copy: "No se encontraron tareas, historias de sprint ni entradas de bóveda con ese término."
        })
      );
    } else {
      all.forEach((result) => {
        const isTask = result.kind === "task";
        const isJira = result.kind === "jira";
        const item = result.item;
        if (isTask) {
          const row = buildTaskRow(item, {
            active: state.selected?.id === item.id && state.selected.kind === "task",
            onSelect: () => {
              state.draft = null;
              state.selected = { kind: "task", id: item.id };
              render();
            }
          });
          listFrag.appendChild(row);
          return;
        }
        const tpl = document.getElementById(isJira ? "jiraItemTpl" : "vaultItemTpl");
        const node = tpl.content.firstElementChild.cloneNode(true);
        if (isJira) {
          fillJiraNode(node, item);
          if (state.selected?.id === item.key && state.selected.kind === "jira") {
            node.classList.add("active");
          }
        } else {
          fillVaultNode(node, item);
          if (state.selected?.id === item.id && state.selected.kind === "vault") {
            node.classList.add("active");
          }
        }
        node.onclick = () => {
          state.draft = null;
          state.selected = { kind: result.kind, id: item.id || item.key };
          render();
        };
        listFrag.appendChild(node);
      });
    }
  } else if (scope === "tasks") {
    refs.listTitle.textContent = TASK_TITLES[mode];
    const tasks = getTaskList(mode);
    refs.listCount.textContent = `${tasks.length}`;
    if (!tasks.length) {
      const actions = [
        {
          label: "+ Nueva tarea",
          primary: true,
          onClick: () => document.getElementById("newTaskBtn").click()
        }
      ];
      if (mode !== "operational-all") {
        actions.push({
          label: "Ver todas",
          onClick: () => {
            state.view = "tasks:operational-all";
            render();
          }
        });
      }
      listFrag.appendChild(
        createEmptyListState({
          title: mode === "operational-today" ? "Todo al día por hoy" : "No hay tareas aquí",
          copy:
            mode === "operational-today"
              ? "Aquí aparecen tareas pendientes con fecha de hoy/vencida o urgentes sin fecha."
              : "Crea una tarea operativa o cambia de filtro para ver otros pendientes.",
          actions
        })
      );
    } else {
      tasks.forEach((item) => {
        const row = buildTaskRow(item, {
          active: state.selected?.id === item.id && state.selected.kind === "task",
          onSelect: () => {
            state.draft = null;
            state.selected = { kind: "task", id: item.id };
            render();
          }
        });
        listFrag.appendChild(row);
      });
    }
  } else if (scope === "jira") {
    if (state.jira.loading) {
      refs.listTitle.textContent = "Sprint (Jira) · Cargando...";
      refs.listCount.textContent = "…";
      for (let i = 0; i < 5; i += 1) {
        const sk = document.createElement("div");
        sk.className = "skeleton-card";
        listFrag.appendChild(sk);
      }
    } else if (state.jira.error) {
      refs.listTitle.textContent = "Sprint (Jira)";
      refs.listCount.textContent = "!";
      listFrag.appendChild(
        createEmptyListState({
          title: "No se pudo conectar con Jira",
          copy: state.jira.error,
          actions: [
            {
              label: "Reintentar",
              primary: true,
              onClick: () => loadJiraSprint(true)
            }
          ]
        })
      );
    } else {
      const jiraIssues = getFilteredJiraIssues();
      const total = state.jira.issues.length;
      refs.listTitle.textContent = state.jira.sprint
        ? `Sprint · ${state.jira.sprint.name}`
        : "Sprint (Jira) · Sin sprint activo";
      refs.listCount.textContent =
        jiraIssues.length === total ? `${total}` : `${jiraIssues.length} de ${total}`;

      if (!jiraIssues.length) {
        const hasFilter = state.jira.assigneeFilter !== "all" || state.jira.issueTypeFilter !== "all";
        listFrag.appendChild(
          createEmptyListState({
            title: hasFilter ? "Sin historias con esos filtros" : "Sin historias en el sprint activo",
            copy: hasFilter
              ? "Prueba limpiando los filtros de responsable o tipo."
              : "No hay elementos activos en el tablero configurado.",
            actions: hasFilter
              ? [
                  {
                    label: "Limpiar filtros",
                    primary: true,
                    onClick: () => {
                      state.jira.assigneeFilter = "all";
                      state.jira.issueTypeFilter = "all";
                      render();
                    }
                  }
                ]
              : []
          })
        );
      } else {
        jiraIssues.forEach((item) => {
          const node = document.getElementById("jiraItemTpl").content.firstElementChild.cloneNode(true);
          fillJiraNode(node, item);
          if (state.selected?.id === item.key && state.selected.kind === "jira") {
            node.classList.add("active");
          }
          node.onclick = () => {
            state.draft = null;
            state.selected = { kind: "jira", id: item.key };
            render();
          };
          listFrag.appendChild(node);
        });
      }
    }
  } else {
    refs.listTitle.textContent = VAULT_TITLES[mode];
    const entries = getVaultList(mode);
    refs.listCount.textContent = `${entries.length}`;
    if (!entries.length) {
      listFrag.appendChild(
        createEmptyListState({
          title: "Bóveda vacía en esta categoría",
          copy: "Guarda enlaces, accesos, comandos reutilizables, pasos o notas importantes.",
          actions: [
            {
              label: "+ Nueva entrada",
              primary: true,
              onClick: () => document.getElementById("newEntryBtn").click()
            }
          ]
        })
      );
    } else {
      entries.forEach((item) => {
        const node = document.getElementById("vaultItemTpl").content.firstElementChild.cloneNode(true);
        fillVaultNode(node, item);
        if (state.selected?.id === item.id && state.selected.kind === "vault") {
          node.classList.add("active");
        }
        node.onclick = () => {
          state.draft = null;
          state.selected = { kind: "vault", id: item.id };
          render();
        };
        listFrag.appendChild(node);
      });
    }
  }
  refs.listPanel.appendChild(listFrag);
}

function getSelectedRecord() {
  if (!state.selected) return null;
  if (state.selected.id === null) return state.draft;
  if (state.selected.kind === "jira") {
    return state.jira.issues.find((item) => item.key === state.selected.id) || null;
  }
  const source = state.selected.kind === "task" ? state.data.tasks : state.data.vault;
  return source.find((item) => item.id === state.selected.id) || null;
}

async function createOperationalTaskFromJira(issue) {
  const payload = {
    title: `Seguimiento operativo · ${issue.key}`,
    notes: `Historia: ${issue.summary}`,
    priority: "medium",
    status: "todo",
    dueDate: null,
    project: state.jira.sprint?.name || "Sprint",
    tags: ["operativa", "jira"],
    workType: "operativa",
    jiraIssueKey: issue.key
  };
  const created = await api("/api/tasks", { method: "POST", body: JSON.stringify(payload) });
  state.view = "tasks:operational-all";
  state.draft = null;
  state.selected = { kind: "task", id: created.id };
  showToast(`Tarea operativa creada para ${issue.key}`, "success");
  await loadData();
}

function formField(name, label, inputHtml) {
  return `<div class="field"><label for="${name}">${label}</label>${inputHtml}</div>`;
}

function setupTaskDatePicker() {
  activeDatePickerCleanup?.();

  const wrapper = refs.detailForm.querySelector("#dueDateField");
  if (!wrapper) return;

  const hiddenInput = wrapper.querySelector("#dueDate");
  const displayInput = wrapper.querySelector("#dueDateDisplay");
  const picker = wrapper.querySelector("#dueDatePicker");
  const toggleButton = wrapper.querySelector("#dueDateToggle");
  const clearButton = wrapper.querySelector("#dueDateClear");

  let visibleMonth = parseIsoDate(hiddenInput.value) || new Date();

  const syncDisplay = () => {
    displayInput.value = formatDueDateLabel(hiddenInput.value);
    clearButton.disabled = !hiddenInput.value;
  };

  const setDate = (value) => {
    hiddenInput.value = value || "";
    syncDisplay();
  };

  const renderCalendar = () => {
    picker.innerHTML = "";

    const header = document.createElement("div");
    header.className = "calendar-header";

    const prev = document.createElement("button");
    prev.type = "button";
    prev.className = "calendar-nav";
    prev.textContent = "‹";
    prev.onclick = () => {
      visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() - 1, 1);
      renderCalendar();
    };

    const title = document.createElement("div");
    title.className = "calendar-title";
    title.textContent = visibleMonth.toLocaleDateString("es-ES", {
      month: "long",
      year: "numeric"
    });

    const next = document.createElement("button");
    next.type = "button";
    next.className = "calendar-nav";
    next.textContent = "›";
    next.onclick = () => {
      visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 1);
      renderCalendar();
    };

    header.append(prev, title, next);
    picker.appendChild(header);

    const weekdays = document.createElement("div");
    weekdays.className = "calendar-weekdays";
    ["L", "M", "X", "J", "V", "S", "D"].forEach((day) => {
      const el = document.createElement("span");
      el.textContent = day;
      weekdays.appendChild(el);
    });
    picker.appendChild(weekdays);

    const grid = document.createElement("div");
    grid.className = "calendar-grid";
    const firstWeekday = (new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1).getDay() + 6) % 7;
    const daysInMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 0).getDate();
    const selected = hiddenInput.value;
    const today = todayString();

    for (let i = 0; i < firstWeekday; i += 1) {
      const filler = document.createElement("span");
      filler.className = "calendar-filler";
      grid.appendChild(filler);
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), day);
      const value = toIsoDate(date);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "calendar-day";
      button.textContent = String(day);
      if (value === selected) button.classList.add("selected");
      if (value === today) button.classList.add("today");
      button.onclick = () => {
        setDate(value);
        picker.classList.add("hidden");
        renderCalendar();
      };
      grid.appendChild(button);
    }

    picker.appendChild(grid);
  };

  const openPicker = () => {
    picker.classList.remove("hidden");
    visibleMonth = parseIsoDate(hiddenInput.value) || new Date();
    renderCalendar();
  };

  const closePicker = () => picker.classList.add("hidden");

  toggleButton.addEventListener("click", () => {
    if (picker.classList.contains("hidden")) {
      openPicker();
      return;
    }
    closePicker();
  });

  displayInput.addEventListener("click", openPicker);

  clearButton.addEventListener("click", () => {
    setDate(null);
    closePicker();
  });

  const closeOnOutsideClick = (event) => {
    if (!wrapper.contains(event.target)) {
      closePicker();
    }
  };

  const closeOnEscape = (event) => {
    if (event.key === "Escape") {
      closePicker();
    }
  };

  document.addEventListener("click", closeOnOutsideClick);
  document.addEventListener("keydown", closeOnEscape);

  syncDisplay();
  renderCalendar();

  activeDatePickerCleanup = () => {
    document.removeEventListener("click", closeOnOutsideClick);
    document.removeEventListener("keydown", closeOnEscape);
    activeDatePickerCleanup = null;
  };
}

function renderTaskForm(task) {
  refs.detailTitle.textContent = task.id ? "Editar tarea" : "Nueva tarea";
  const tags = (task.tags || []).join(", ");
  refs.detailForm.innerHTML = `
    ${formField("title", "Título", `<input id="title" type="text" value="${escapeHtml(task.title || "")}" placeholder="¿Qué necesitas hacer?" required />`)}
    <div class="row">
      ${formField("priority", "Prioridad", `
        <select id="priority">
          ${["urgent", "high", "medium", "low"]
            .map((p) => `<option ${task.priority === p ? "selected" : ""} value="${p}">${PRIORITY_LABELS[p]}</option>`)
            .join("")}
        </select>
      `)}
      ${formField("status", "Estado", `
        <select id="status">
          ${["todo", "doing", "blocked", "done"]
            .map((p) => `<option ${task.status === p ? "selected" : ""} value="${p}">${STATUS_LABELS[p]}</option>`)
            .join("")}
        </select>
      `)}
    </div>
    ${formField(
      "dueDateDisplay",
      "Fecha límite",
      `<div id="dueDateField" class="date-picker-field">
        <input id="dueDateDisplay" type="text" readonly />
        <input id="dueDate" type="hidden" value="${task.dueDate || ""}" />
        <button type="button" id="dueDateToggle" class="date-picker-toggle secondary-btn" aria-label="Abrir calendario">📅</button>
        <button type="button" id="dueDateClear" class="date-picker-clear ghost-btn">Limpiar</button>
        <div id="dueDatePicker" class="date-picker-popup hidden"></div>
      </div>`
    )}
    <div class="row">
      ${formField("project", "Proyecto", `<input id="project" type="text" value="${escapeHtml(task.project || "")}" placeholder="Ej. Sprint R39" />`)}
      ${formField("jiraIssueKey", "Historia Jira", `<input id="jiraIssueKey" type="text" value="${escapeHtml(task.jiraIssueKey || "")}" placeholder="VD20-123" />`)}
    </div>
    ${formField("tags", "Etiquetas (separadas por coma)", `<input id="tags" type="text" value="${escapeHtml(tags)}" placeholder="ios, seguimiento, qa" />`)}
    ${formField("notes", "Notas", `<textarea id="notes" placeholder="Contexto, pasos, comentarios...">${escapeHtml(task.notes || "")}</textarea>`)}
    <div class="small-actions">
      <button class="primary" type="submit">Guardar cambios</button>
      ${task.id ? `<button type="button" id="deleteBtn" class="danger-btn">Eliminar</button>` : ""}
    </div>
  `;
  refs.detailForm.onsubmit = async (event) => {
    event.preventDefault();
    const payload = {
      title: refs.detailForm.querySelector("#title").value,
      priority: refs.detailForm.querySelector("#priority").value,
      status: refs.detailForm.querySelector("#status").value,
      dueDate: refs.detailForm.querySelector("#dueDate").value || null,
      project: refs.detailForm.querySelector("#project").value,
      jiraIssueKey: refs.detailForm.querySelector("#jiraIssueKey").value || null,
      tags: parseTags(refs.detailForm.querySelector("#tags").value),
      notes: refs.detailForm.querySelector("#notes").value,
      workType: "operativa"
    };
    try {
      if (task.id) {
        await api(`/api/tasks/${task.id}`, { method: "PUT", body: JSON.stringify(payload) });
        state.selected = { kind: "task", id: task.id };
        showToast("Tarea actualizada", "success");
      } else {
        const created = await api("/api/tasks", { method: "POST", body: JSON.stringify(payload) });
        state.draft = null;
        state.selected = { kind: "task", id: created.id };
        showToast("Tarea creada", "success");
      }
      await loadData();
    } catch (error) {
      showToast(`No se pudo guardar: ${error.message}`, "error");
    }
  };
  const deleteBtn = refs.detailForm.querySelector("#deleteBtn");
  if (deleteBtn) {
    deleteBtn.onclick = async () => {
      await deleteTask(task);
    };
  }

  setupTaskDatePicker();
}

function renderVaultForm(entry) {
  activeDatePickerCleanup?.();
  refs.detailTitle.textContent = entry.id ? "Editar entrada" : "Nueva entrada · Bóveda";
  const tags = (entry.tags || []).join(", ");
  const isCommand = entry.type === "command";
  refs.detailForm.innerHTML = `
    <div class="row">
      ${formField("title", "Título", `<input id="title" type="text" value="${escapeHtml(entry.title || "")}" placeholder="Nombre del recurso" required />`)}
      ${formField("type", "Tipo", `
        <select id="type">
          ${["link", "access", "runbook", "command", "note"]
            .map((p) => `<option ${entry.type === p ? "selected" : ""} value="${p}">${VAULT_TYPE_LABELS[p]}</option>`)
            .join("")}
        </select>
      `)}
    </div>
    <div class="row">
      ${formField("url", "URL", `<input id="url" type="text" value="${escapeHtml(entry.meta?.url || "")}" placeholder="https://..." />`)}
      ${formField("username", "Usuario / referencia", `<input id="username" type="text" value="${escapeHtml(entry.meta?.username || "")}" placeholder="usuario o ambiente" />`)}
    </div>
    ${formField("tags", "Etiquetas (separadas por coma)", `<input id="tags" type="text" value="${escapeHtml(tags)}" placeholder="git, deploy, vpn" />`)}
    ${formField("content", "Contenido", `<textarea id="content" placeholder="Comando, pasos o notas...">${escapeHtml(entry.content || "")}</textarea>`)}
    ${
      isCommand
        ? `<div class="secondary">Tip: usa placeholders como <code>{{rama}}</code> o <code>{{ambiente}}</code> para completarlos al copiar.</div>`
        : ""
    }
    <div class="small-actions">
      <label class="checkbox-label"><input id="favorite" type="checkbox" ${entry.favorite ? "checked" : ""} /> Favorito</label>
      <button class="primary" type="submit">Guardar</button>
      ${entry.id ? `<button type="button" id="copyBtn" class="secondary-btn">Copiar</button>` : ""}
      ${entry.id ? `<button type="button" id="deleteBtn" class="danger-btn">Eliminar</button>` : ""}
    </div>
  `;

  refs.detailForm.onsubmit = async (event) => {
    event.preventDefault();
    const payload = {
      title: refs.detailForm.querySelector("#title").value,
      type: refs.detailForm.querySelector("#type").value,
      tags: parseTags(refs.detailForm.querySelector("#tags").value),
      favorite: refs.detailForm.querySelector("#favorite").checked,
      content: refs.detailForm.querySelector("#content").value,
      meta: {
        url: refs.detailForm.querySelector("#url").value,
        username: refs.detailForm.querySelector("#username").value
      }
    };
    try {
      if (entry.id) {
        await api(`/api/vault/${entry.id}`, { method: "PUT", body: JSON.stringify(payload) });
        state.selected = { kind: "vault", id: entry.id };
        showToast("Entrada actualizada", "success");
      } else {
        const created = await api("/api/vault", { method: "POST", body: JSON.stringify(payload) });
        state.draft = null;
        state.selected = { kind: "vault", id: created.id };
        showToast("Entrada guardada en bóveda", "success");
      }
      await loadData();
    } catch (error) {
      showToast(`Error al guardar: ${error.message}`, "error");
    }
  };

  const deleteBtn = refs.detailForm.querySelector("#deleteBtn");
  if (deleteBtn) {
    deleteBtn.onclick = async () => {
      if (!confirm("¿Eliminar esta entrada?")) return;
      await api(`/api/vault/${entry.id}`, { method: "DELETE" });
      state.selected = null;
      state.draft = null;
      showToast("Entrada eliminada", "info");
      await loadData();
    };
  }

  const copyBtn = refs.detailForm.querySelector("#copyBtn");
  if (copyBtn) {
    copyBtn.onclick = async () => {
      let value = refs.detailForm.querySelector("#content").value || "";
      if (refs.detailForm.querySelector("#type").value === "command") {
        const names = [...new Set((value.match(/\{\{([a-zA-Z0-9_-]+)\}\}/g) || []).map((s) => s.slice(2, -2)))];
        names.forEach((name) => {
          const promptValue = prompt(`Valor para ${name}:`) ?? "";
          value = value.replaceAll(`{{${name}}}`, promptValue);
        });
      }
      await navigator.clipboard.writeText(value);
      await api(`/api/vault/${entry.id}`, {
        method: "PUT",
        body: JSON.stringify({ ...entry, lastUsedAt: new Date().toISOString() })
      });
      showToast("Copiado al portapapeles", "success");
      await loadData();
    };
  }
}

function renderJiraIssueDetail(issue) {
  activeDatePickerCleanup?.();
  refs.detailTitle.textContent = `Historia · ${issue.key}`;
  refs.detailForm.classList.remove("hidden");
  refs.emptyDetail.classList.add("hidden");
  refs.detailForm.onsubmit = (e) => e.preventDefault();

  const detail = state.jira.details[issue.key];
  const level = getJiraPrioritySignal(issue.priority);
  const spVal = getStoryPointsValue(detail?.storyPoints ?? issue.storyPoints);
  const browseUrl = detail?.browseUrl || issue.browseUrl;
  const labels = detail?.labels || [];
  const comments = detail?.comments || [];

  refs.detailForm.innerHTML = `
    <div class="jira-detail-header">
      <div class="jira-detail-top">
        <span class="badge jira-chip">${escapeHtml(issue.key)}</span>
        ${
          browseUrl
            ? `<a class="jira-external-link" href="${escapeHtml(browseUrl)}" target="_blank" rel="noopener noreferrer">Abrir en Jira ↗</a>`
            : ""
        }
      </div>
      <div class="jira-detail-title">${escapeHtml(issue.summary || "")}</div>
    </div>

    <div class="jira-meta-grid">
      <div class="jira-meta-card">
        <span class="meta-label">Estado</span>
        <span class="meta-val">${escapeHtml(issue.status || "—")}</span>
      </div>
      <div class="jira-meta-card">
        <span class="meta-label">Prioridad</span>
        <span class="meta-val">
          <span class="priority-signal" data-level="${level}"></span>
          <span>${escapeHtml(issue.priority || "—")}</span>
        </span>
      </div>
      <div class="jira-meta-card">
        <span class="meta-label">Responsable</span>
        <span class="meta-val">${escapeHtml(issue.assignee || "Sin asignar")}</span>
      </div>
      <div class="jira-meta-card">
        <span class="meta-label">Story Points</span>
        <span class="meta-val">${spVal === null ? "Sin estimar" : `${spVal} SP`}</span>
      </div>
    </div>

    ${
      labels.length
        ? `<div class="field">
            <label>Etiquetas</label>
            <div class="jira-labels">${labels.map((l) => `<span class="badge">${escapeHtml(l)}</span>`).join("")}</div>
          </div>`
        : ""
    }

    <div class="field">
      <label>Descripción</label>
      ${
        detail
          ? `<div class="jira-doc">${adfToHtml(detail.description)}</div>`
          : `<div class="skeleton-card" style="height: 110px"></div>`
      }
    </div>

    ${
      comments.length
        ? `<div class="field">
            <label>Comentarios (${comments.length})</label>
            <div class="jira-comments">
              ${comments
                .slice(-5)
                .map(
                  (c) => `
                  <div class="jira-comment">
                    <div class="jira-comment-head">
                      <strong>${escapeHtml(c.author)}</strong>
                      <span>${escapeHtml((c.created || "").slice(0, 10))}</span>
                    </div>
                    <div class="jira-doc" style="max-height:none;padding:0;border:none;background:transparent">${adfToHtml(c.body)}</div>
                  </div>`
                )
                .join("")}
            </div>
          </div>`
        : ""
    }

    <div class="small-actions">
      <button type="button" class="primary" id="createOperationalFromJira">+ Crear tarea operativa</button>
      <button type="button" id="refreshJiraDetail" class="secondary-btn">Actualizar detalle</button>
    </div>
  `;

  refs.detailForm.querySelector("#createOperationalFromJira").onclick = async () => {
    await createOperationalTaskFromJira(issue);
  };
  refs.detailForm.querySelector("#refreshJiraDetail").onclick = async () => {
    delete state.jira.details[issue.key];
    renderJiraIssueDetail(issue);
    try {
      await loadJiraIssueDetail(issue.key);
      showToast(`Detalle de ${issue.key} actualizado`, "success");
      render();
    } catch (error) {
      showToast(`No se pudo cargar detalle: ${error.message}`, "error");
    }
  };
  if (!detail) {
    loadJiraIssueDetail(issue.key)
      .then(() => render())
      .catch(() => {
        showToast(`No se pudo cargar el detalle de ${issue.key}`, "error");
      });
  }
}

function renderDetail() {
  if (!state.selected) {
    activeDatePickerCleanup?.();
  }
  const selected = getSelectedRecord();
  const hasDetail = Boolean(selected);
  document.body.classList.toggle("has-detail-open", hasDetail);
  refs.closeDetailBtn.classList.toggle("hidden", !hasDetail);

  if (!selected) {
    activeDatePickerCleanup?.();
    refs.detailTitle.textContent = "Detalle";
    refs.detailForm.classList.add("hidden");
    refs.emptyDetail.classList.remove("hidden");
    return;
  }
  refs.emptyDetail.classList.add("hidden");
  refs.detailForm.classList.remove("hidden");
  if (state.selected.kind === "task") {
    renderTaskForm(selected);
  } else if (state.selected.kind === "jira") {
    renderJiraIssueDetail(selected);
  } else {
    renderVaultForm(selected);
  }
}

function renderQuickFilters() {
  activeJiraFiltersCleanup?.();
  refs.quickFilters.innerHTML = "";
  refs.quickFilters.classList.remove("jira-filters");

  if (state.search.trim()) {
    refs.quickFilters.classList.add("hidden");
    return;
  }

  const [scope] = state.view.split(":");
  if (scope === "jira") {
    const assignees = [...new Set(state.jira.issues.map((issue) => issue.assignee || "Sin asignar"))]
      .sort((a, b) => a.localeCompare(b));
    const options = [
      { key: "all", label: "Todas las personas" },
      ...assignees.map((name) =>
        name === "Sin asignar"
          ? { key: "__unassigned__", label: "Sin asignar" }
          : { key: name, label: name }
      )
    ];
    refs.quickFilters.classList.remove("hidden");
    refs.quickFilters.classList.add("jira-filters");
    const toolbar = document.createElement("div");
    toolbar.className = "jira-filter-row";
    const dropdowns = [];

    const createDropdownField = (labelText, optionsList, currentValue, onChange) => {
      const field = document.createElement("details");
      field.className = "jira-filter-dropdown";
      if (currentValue !== "all") {
        field.classList.add("has-filter");
      }
      const selected = optionsList.find((item) => item.key === currentValue) || optionsList[0];
      const trigger = document.createElement("summary");
      trigger.className = "jira-filter-trigger";
      trigger.innerHTML = `<span class="jira-filter-trigger-label">${escapeHtml(labelText)}:</span><span class="jira-filter-trigger-value">${escapeHtml(selected.label)}</span>`;

      field.addEventListener("toggle", () => {
        if (field.open) {
          dropdowns.forEach((other) => {
            if (other !== field) other.open = false;
          });
        }
      });

      const popup = document.createElement("div");
      popup.className = "jira-filter-popup";
      optionsList.forEach((item) => {
        const option = document.createElement("button");
        option.type = "button";
        option.className = "jira-filter-option";
        option.textContent = item.label;
        if (item.key === currentValue) {
          option.classList.add("active");
        }
        option.onclick = () => {
          onChange(item.key);
          state.selected = null;
          state.draft = null;
          field.open = false;
          render();
        };
        popup.appendChild(option);
      });
      field.appendChild(trigger);
      field.appendChild(popup);
      dropdowns.push(field);
      return field;
    };

    toolbar.appendChild(
      createDropdownField("Responsable", options, state.jira.assigneeFilter, (value) => {
        state.jira.assigneeFilter = value;
      })
    );

    const typeOptions = [
      { key: "all", label: "Todos" },
      { key: "story", label: "Historias" },
      { key: "task", label: "Tasks" },
      { key: "bug", label: "Bugs" }
    ];
    toolbar.appendChild(
      createDropdownField("Tipo", typeOptions, state.jira.issueTypeFilter, (value) => {
        state.jira.issueTypeFilter = value;
      })
    );

    if (state.jira.assigneeFilter !== "all" || state.jira.issueTypeFilter !== "all") {
      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "ghost-btn jira-filter-clear";
      clearBtn.textContent = "Limpiar filtros";
      clearBtn.onclick = () => {
        state.jira.assigneeFilter = "all";
        state.jira.issueTypeFilter = "all";
        state.selected = null;
        render();
      };
      toolbar.appendChild(clearBtn);
    }

    refs.quickFilters.appendChild(toolbar);

    const onOutsideClick = (event) => {
      if (!toolbar.contains(event.target)) {
        dropdowns.forEach((d) => {
          d.open = false;
        });
      }
    };
    const onEscape = (event) => {
      if (event.key === "Escape") {
        dropdowns.forEach((d) => {
          d.open = false;
        });
      }
    };
    document.addEventListener("click", onOutsideClick);
    document.addEventListener("keydown", onEscape);
    activeJiraFiltersCleanup = () => {
      document.removeEventListener("click", onOutsideClick);
      document.removeEventListener("keydown", onEscape);
      activeJiraFiltersCleanup = null;
    };
    return;
  }

  const source = scope === "tasks" ? TASK_QUICK_FILTERS : VAULT_QUICK_FILTERS;
  refs.quickFilters.classList.remove("hidden");
  source.forEach((item) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "quick-filter";
    if (item.view === state.view) {
      button.classList.add("active");
    }
    button.dataset.view = item.view;
    button.textContent = item.label;
    button.onclick = () => {
      state.view = item.view;
      state.selected = null;
      state.draft = null;
      render();
    };
    refs.quickFilters.appendChild(button);
  });
}

function render() {
  const [scope] = state.view.split(":");
  document.querySelectorAll(".menu-group").forEach((group) => {
    group.open = group.dataset.menuGroup === scope;
  });
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.classList.toggle("active", button.dataset.view === state.view && !state.search.trim());
  });
  updateNavCounts();
  renderQuickFilters();
  renderList();
  renderDetail();
}

function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return (
    target.isContentEditable ||
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT"
  );
}

function wireEvents() {
  initTheme();
  setupEditorResizer();

  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", async () => {
      state.search = "";
      refs.searchInput.value = "";
      state.view = button.dataset.view;
      state.selected = null;
      state.draft = null;
      if (state.view === "jira:sprint") {
        await loadJiraSprint();
      }
      render();
    });
  });

  refs.refreshSprintBtn?.addEventListener("click", () => {
    loadJiraSprint(true);
  });

  refs.closeDetailBtn?.addEventListener("click", () => {
    state.selected = null;
    state.draft = null;
    render();
  });

  document.getElementById("newTaskBtn").onclick = () => {
    state.draft = {
      title: "",
      priority: "medium",
      status: "todo",
      dueDate: null,
      project: "",
      jiraIssueKey: null,
      workType: "operativa",
      tags: [],
      notes: ""
    };
    state.selected = { kind: "task", id: null };
    render();
    refs.detailForm.querySelector("#title")?.focus();
  };

  document.getElementById("newEntryBtn").onclick = () => {
    state.draft = {
      title: "",
      type: "note",
      content: "",
      tags: [],
      meta: {},
      favorite: false
    };
    state.selected = { kind: "vault", id: null };
    render();
    refs.detailForm.querySelector("#title")?.focus();
  };

  refs.searchInput.addEventListener("input", (event) => {
    state.search = event.target.value || "";
    render();
  });

  document.getElementById("exportBtn").onclick = () => {
    window.location.href = "/api/export";
    showToast("Exportando respaldo JSON...", "info");
  };

  refs.importFile.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const raw = await file.text();
    if (!confirm("Se reemplazarán los datos actuales. ¿Continuar?")) {
      event.target.value = "";
      return;
    }
    try {
      await api("/api/import", { method: "POST", body: raw });
      event.target.value = "";
      state.selected = null;
      state.draft = null;
      showToast("Respaldo importado correctamente", "success");
      await loadData();
    } catch (error) {
      showToast(`Error importando respaldo: ${error.message}`, "error");
    }
  });

  document.addEventListener("keydown", (event) => {
    const hasModifier = event.metaKey || event.ctrlKey || event.altKey;
    const typing = isTypingTarget(event.target);

    if ((event.key === "k" && (event.metaKey || event.ctrlKey)) || event.key === "/") {
      if (event.key === "/" && (hasModifier || typing)) {
        return;
      }
      event.preventDefault();
      refs.searchInput.focus();
    }
    if (!hasModifier && !typing && event.key === "n") {
      event.preventDefault();
      document.getElementById("newTaskBtn").click();
    }
    if (!hasModifier && !typing && event.key === "v") {
      event.preventDefault();
      document.getElementById("newEntryBtn").click();
    }
  });
}

wireEvents();
loadData().catch((error) => {
  refs.listPanel.innerHTML = `<div class="empty-state">Error cargando datos: ${escapeHtml(error.message)}</div>`;
});
