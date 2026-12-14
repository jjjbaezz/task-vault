import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Bell,
  BookOpen,
  CalendarCheck2,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  Flag,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Star,
  StickyNote,
  Sun,
  Sunrise,
  User,
  X,
  Zap
} from "lucide-react";
import type {
  AppNotification,
  AppSettings,
  JiraIssue,
  JiraIssueDetail,
  JiraMetricsPayload,
  JiraPrivateNote,
  JiraSprint,
  JiraTransition,
  JiraUser,
  MyDayResponse,
  Reminder,
  ReminderInput,
  Selection,
  Task,
  TaskStatus,
  ToastItem,
  VaultEntry,
  VaultType,
  ViewKey
} from "./types";
import { api } from "./lib/api";
import {
  cn,
  daysRemaining,
  DEFAULT_QUICK_TRANSITION_STATUS,
  formatSprintDaysTooltip,
  getInitials,
  getJiraPrioritySignal,
  getJiraStatusCategory,
  getJiraTypeCategory,
  getStoryPointsValue,
  getJiraIssueStage,
  normalizeStatusLabel,
  sortJiraIssues,
  sortTasks,
  STATUS_LABELS,
  todayString,
  VAULT_TYPE_LABELS
} from "./lib/utils";
import { CommandPalette } from "./components/CommandPalette";
import { CopyActions } from "./components/CopyActions";
import { DetailPanel } from "./components/DetailPanel";
import { JiraFlagModal, type JiraFlagRequest } from "./components/JiraFlagModal";
import { JiraTransitionModal, type JiraTransitionRequest } from "./components/JiraTransitionModal";
import { MetricsDashboard } from "./components/MetricsDashboard";
import { OverlayDropdown, type DropdownOption } from "./components/OverlayDropdown";
import { SettingsPanel } from "./components/SettingsPanel";
import { MyDayView } from "./components/MyDayView";
import { NotificationBell } from "./components/NotificationBell";
import { useNotifications } from "./lib/useNotifications";
import { SwipeTaskCard } from "./components/SwipeTaskCard";
import { SwipeToDelete } from "./components/SwipeToDelete";
import { SwipeToTransition } from "./components/SwipeToTransition";
import { WorkDeckLogo } from "./components/WorkDeckLogo";

const TASK_TITLES: Record<string, string> = {
  "operational-today": "Mis tareas · Hoy",
  "operational-overdue": "Mis tareas · Atrasadas",
  "operational-priority": "Mis tareas · Por prioridad",
  "operational-all": "Mis tareas · Todas",
  "operational-done": "Mis tareas · Hechas"
};

const VAULT_TITLES: Record<string, string> = {
  favorites: "Recursos · Favoritos",
  all: "Recursos · Todos",
  link: "Recursos · Enlaces",
  runbook: "Recursos · Pasos",
  command: "Recursos · Comandos",
  note: "Recursos · Notas"
};

const TASK_FILTERS: Array<{ view: ViewKey; label: string }> = [
  { view: "tasks:operational-today", label: "Hoy" },
  { view: "tasks:operational-overdue", label: "Atrasadas" },
  { view: "tasks:operational-priority", label: "Prioridad" },
  { view: "tasks:operational-all", label: "Todas" },
  { view: "tasks:operational-done", label: "Hechas" }
];

const VAULT_FILTERS: Array<{ view: ViewKey; label: string }> = [
  { view: "vault:all", label: "Todos" },
  { view: "vault:favorites", label: "Favoritos" },
  { view: "vault:link", label: "Enlaces" },
  { view: "vault:runbook", label: "Pasos" },
  { view: "vault:command", label: "Comandos" },
  { view: "vault:note", label: "Notas" }
];

const VAULT_CREATE_OPTIONS: Record<string, { type: VaultType; label: string }> = {
  "vault:link": { type: "link", label: "Nuevo enlace" },
  "vault:runbook": { type: "runbook", label: "Nuevos pasos" },
  "vault:command": { type: "command", label: "Nuevo comando" },
  "vault:note": { type: "note", label: "Nueva nota" }
};

const JIRA_STAGE_FILTERS = [
  { key: "dev", label: "En desarrollo" },
  { key: "qa", label: "En QA" },
  { key: "blocked", label: "Bloqueadas" },
  { key: "todo", label: "Por empezar" },
  { key: "done", label: "Terminadas" }
];

const TYPE_FILTER_OPTIONS: DropdownOption[] = [
  { key: "all", label: "Todos" },
  { key: "story", label: "Historias" },
  { key: "task", label: "Tasks" },
  { key: "bug", label: "Bugs" }
];

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return target.isContentEditable || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function resolveInitialTheme(): "light" | "dark" {
  const saved = localStorage.getItem("task-vault-theme");
  if (saved === "light" || saved === "dark") return saved;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export default function App() {
  const [theme, setTheme] = useState<"light" | "dark">(resolveInitialTheme);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [vault, setVault] = useState<VaultEntry[]>([]);
  const [jiraNotes, setJiraNotes] = useState<Record<string, JiraPrivateNote>>({});
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [dataError, setDataError] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const initialViewApplied = useRef(false);

  const [view, setView] = useState<ViewKey>("tasks:operational-today");
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    tasks: true,
    jira: true,
    vault: false
  });
  const [search, setSearch] = useState("");
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [selection, setSelection] = useState<Selection | null>(null);
  const [draftTask, setDraftTask] = useState<Partial<Task> | null>(null);
  const [draftVault, setDraftVault] = useState<Partial<VaultEntry> | null>(null);

  // Jira state
  const [jiraLoaded, setJiraLoaded] = useState(false);
  const [jiraLoading, setJiraLoading] = useState(false);
  const [jiraError, setJiraError] = useState<string | null>(null);
  const [jiraSprint, setJiraSprint] = useState<JiraSprint | null>(null);
  const [jiraSprints, setJiraSprints] = useState<JiraSprint[]>([]);
  const [selectedSprintId, setSelectedSprintId] = useState<number | null>(null);
  const [jiraUser, setJiraUser] = useState<JiraUser | null>(null);
  const [jiraIssues, setJiraIssues] = useState<JiraIssue[]>([]);
  const [jiraAssigneeFilter, setJiraAssigneeFilter] = useState("all");
  const [jiraTypeFilter, setJiraTypeFilter] = useState<string[]>([]);
  const [jiraStageFilter, setJiraStageFilter] = useState("all");
  const [jiraDetails, setJiraDetails] = useState<Record<string, JiraIssueDetail>>({});
  const [jiraDetailLoading, setJiraDetailLoading] = useState(false);
  const [pendingJiraTransition, setPendingJiraTransition] = useState<JiraTransitionRequest | null>(null);
  const [pendingJiraFlag, setPendingJiraFlag] = useState<JiraFlagRequest | null>(null);

  // Jira metrics state
  const [metrics, setMetrics] = useState<JiraMetricsPayload | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [metricsError, setMetricsError] = useState<string | null>(null);

  // Mi día state
  const [myDay, setMyDay] = useState<MyDayResponse | null>(null);
  const [myDayLoading, setMyDayLoading] = useState(false);
  const [myDayError, setMyDayError] = useState<string | null>(null);
  const myDayRequestRef = useRef(0);
  // Los atajos de teclado se registran antes que handleViewChange; este ref apunta a la versión vigente
  const handleViewChangeRef = useRef<(next: ViewKey) => void>(() => {});

  // Editor resizer width
  const [editorWidth, setEditorWidth] = useState<number>(() => {
    const persisted = Number(localStorage.getItem("task-vault-editor-width"));
    return Number.isFinite(persisted) && persisted >= 300 && persisted <= 720 ? persisted : 380;
  });

  // Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [settingsPanelKey, setSettingsPanelKey] = useState(0);
  const layoutRef = useRef<HTMLDivElement>(null);

  const notify = useCallback(
    (message: string, variant: ToastItem["variant"] = "info", durationMs = 2800) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, message, variant }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, durationMs);
    },
    []
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("task-vault-theme", theme);
  }, [theme]);

  // Sin aviso: el cambio de tema ya se ve en pantalla.
  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  }, []);

  const loadData = useCallback(async () => {
    try {
      const payload = await api.getData();
      setTasks(payload.tasks || []);
      setVault(payload.vault || []);
      setJiraNotes(payload.jiraNotes || {});
      setReminders(payload.reminders || []);
      if (payload.settings) setSettings(payload.settings);
      setDataError(null);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : "Error cargando datos");
    }
  }, []);

  const loadJiraSprintsList = useCallback(async () => {
    try {
      const res = await api.getJiraSprints();
      setJiraSprints(res.sprints || []);
    } catch {}
  }, []);

  const loadJiraSprint = useCallback(
    async (sprintId?: number | null, showFeedback = false) => {
      setJiraLoading(true);
      setJiraError(null);
      try {
        const res = await api.getJiraSprint(sprintId);
        setJiraLoaded(true);
        setJiraSprint(res.sprint);
        setSelectedSprintId(res.sprint?.id ?? null);
        if (res.user) setJiraUser(res.user);
        setJiraIssues(sortJiraIssues(res.issues || []));
        if (showFeedback) {
          notify("Sprint actualizado desde Jira", "success");
        }
      } catch (err) {
        setJiraLoaded(true);
        const msg = err instanceof Error ? err.message : "Error consultando Jira";
        setJiraError(msg);
        setJiraIssues([]);
        if (showFeedback) notify(msg, "error");
      } finally {
        setJiraLoading(false);
      }
    },
    [notify]
  );

  const loadJiraMetrics = useCallback(
    async (refresh = false) => {
      setMetricsLoading(true);
      setMetricsError(null);
      try {
        const payload = await api.getJiraMetrics(refresh);
        setMetrics(payload);
        if (payload.user) setJiraUser(payload.user);
        if (refresh) notify("Métricas actualizadas desde Jira", "success");
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Error cargando métricas";
        setMetricsError(msg);
        if (refresh) notify(msg, "error");
      } finally {
        setMetricsLoading(false);
      }
    },
    [notify]
  );

  const loadMyDay = useCallback(
    async (refresh = false) => {
      // Ignorar respuestas de peticiones anteriores si llega una más nueva
      const requestId = ++myDayRequestRef.current;
      setMyDayLoading(true);
      try {
        const payload = await api.getMyDay(refresh);
        if (requestId !== myDayRequestRef.current) return;
        setMyDay(payload);
        setMyDayError(null);
        if (payload.user) setJiraUser(payload.user);
        if (refresh) notify("Mi día actualizado", "success");
      } catch (err) {
        if (requestId !== myDayRequestRef.current) return;
        const msg = err instanceof Error ? err.message : "Error cargando Mi día";
        setMyDayError(msg);
        if (refresh) notify(msg, "error");
      } finally {
        if (requestId === myDayRequestRef.current) setMyDayLoading(false);
      }
    },
    [notify]
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Fetch Jira issue detail when selected
  useEffect(() => {
    if (selection?.kind !== "jira") return;
    const key = selection.id;
    if (jiraDetails[key]) return;
    let active = true;
    setJiraDetailLoading(true);
    api
      .getJiraIssue(key)
      .then((detail) => {
        if (!active) return;
        setJiraDetails((prev) => ({ ...prev, [key]: detail }));
      })
      .catch((err) => {
        if (!active) return;
        notify(`Error al cargar ${key}: ${err instanceof Error ? err.message : ""}`, "error");
      })
      .finally(() => {
        if (active) setJiraDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selection, jiraDetails, notify]);

  const startNewTask = useCallback(() => {
    setDraftVault(null);
    setDraftTask({
      title: "",
      priority: "medium",
      status: "todo",
      dueDate: null,
      project: "",
      jiraIssueKey: null,
      workType: "operativa",
      tags: [],
      notes: ""
    });
    setSelection({ kind: "task", id: null });
    if (view === "jira:metrics") {
      setView("tasks:operational-all");
    }
  }, [view]);

  const startNewVault = useCallback(() => {
    setDraftTask(null);
    setDraftVault({
      title: "",
      type: VAULT_CREATE_OPTIONS[view]?.type || "note",
      content: "",
      tags: [],
      meta: {},
      favorite: view === "vault:favorites"
    });
    setSelection({ kind: "vault", id: null });
    if (view === "jira:metrics") {
      setView("vault:all");
    }
  }, [view]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const hasModifier = event.metaKey || event.ctrlKey || event.altKey;
      const typing = isTypingTarget(event.target);

      if ((event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) || (event.key === "/" && !hasModifier && !typing)) {
        event.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (!hasModifier && !typing && event.key.toLowerCase() === "n") {
        event.preventDefault();
        startNewTask();
      }
      if (!hasModifier && !typing && event.key.toLowerCase() === "v") {
        event.preventDefault();
        startNewVault();
      }
      if (!hasModifier && !typing && event.key.toLowerCase() === "h") {
        event.preventDefault();
        handleViewChangeRef.current("home:my-day");
      }
      if (
        event.key === "Escape" &&
        !typing &&
        !paletteOpen &&
        !pendingJiraTransition &&
        !pendingJiraFlag
      ) {
        setSelection(null);
        setDraftTask(null);
        setDraftVault(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [paletteOpen, pendingJiraFlag, pendingJiraTransition, startNewTask, startNewVault]);

  const handleViewChange = useCallback(
    (nextView: ViewKey) => {
      setSearch("");
      setView(nextView);
      setSelection(null);
      setDraftTask(null);
      setDraftVault(null);
      const [scope] = nextView.split(":");
      setOpenGroups((prev) => ({ ...prev, [scope]: true }));

      if (nextView === "jira:sprint") {
        if (!jiraLoaded) {
          loadJiraSprint(null, false);
        }
        if (!jiraSprints.length) {
          loadJiraSprintsList();
        }
      } else if (nextView === "jira:metrics") {
        if (!metrics) {
          loadJiraMetrics(false);
        }
      }
    },
    [jiraLoaded, jiraSprints.length, loadJiraMetrics, loadJiraSprint, loadJiraSprintsList, metrics]
  );

  useEffect(() => {
    handleViewChangeRef.current = handleViewChange;
  }, [handleViewChange]);

  // ---------- Notificaciones ----------

  /** Lleva a lo que señala la notificación: la historia de Jira o la tarea (los recordatorios no tienen destino). */
  const openNotification = useCallback(
    (notification: AppNotification) => {
      const target = notification.target;
      if (!target) return;

      if (target.kind === "jira") {
        const known =
          jiraIssues.some((issue) => issue.key === target.key) ||
          Boolean(myDay?.jira?.openIssues.some((issue) => issue.key === target.key)) ||
          Boolean(metrics?.history.some((entry) => entry.issues?.some((issue) => issue.key === target.key)));
        if (known) {
          if (view === "settings:general") handleViewChange("home:my-day");
          setSelection({ kind: "jira", id: target.key });
        } else if (target.url) {
          window.open(target.url, "_blank", "noopener,noreferrer");
        }
        return;
      }

      if (target.kind === "task") {
        if (!tasks.some((task) => task.id === target.id)) {
          notify("Esa tarea ya no existe", "info");
          return;
        }
        if (!(view.startsWith("tasks:") || view === "home:my-day")) {
          handleViewChange("tasks:operational-all");
        }
        setSelection({ kind: "task", id: target.id });
      }
    },
    [handleViewChange, jiraIssues, metrics, myDay, notify, tasks, view]
  );

  const showInAppNotification = useCallback(
    (notification: AppNotification) => {
      const variant = notification.type === "jira-returned" || notification.type === "task-overdue" ? "error" : "info";
      notify(notification.title, variant, 6000);
    },
    [notify]
  );

  const notifications = useNotifications({ onInAppAlert: showInAppNotification, onOpen: openNotification });

  useEffect(() => {
    document.title = notifications.unread ? `(${notifications.unread}) WorkDeck` : "WorkDeck";
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (link) {
      link.href = notifications.unread ? "/favicon-unread.svg" : "/favicon.svg";
    }
  }, [notifications.unread]);

  const openNotificationSettings = useCallback(() => {
    handleViewChange("settings:general");
    // Espera a que se monte Configuración para llevar la vista a la sección de avisos
    window.setTimeout(() => {
      document.getElementById("settings-notifications")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 350);
  }, [handleViewChange]);

  // Abrir la vista inicial elegida en Configuración (solo al cargar la app)
  useEffect(() => {
    if (initialViewApplied.current || !settings) return;
    initialViewApplied.current = true;
    if (settings.general.defaultView !== view) {
      handleViewChange(settings.general.defaultView);
    }
  }, [settings, view, handleViewChange]);

  const handleSettingsSaved = useCallback((next: AppSettings) => {
    setSettings(next);
    // Las métricas y Mi día dependen de las columnas, los sprints y los umbrales: forzar recarga
    setMetrics(null);
    setMyDay(null);
  }, []);

  const handleJiraConnectionSaved = useCallback(() => {
    setMetrics(null);
    setMyDay(null);
    setJiraLoaded(false);
    setJiraSprint(null);
    setJiraSprints([]);
    setSelectedSprintId(null);
    setJiraIssues([]);
    setJiraDetails({});
    setJiraUser(null);
    setJiraError(null);
  }, []);

  const jiraBoards = settings?.jira.boards ?? [];
  const activeBoardId = settings?.jira.activeBoardId ?? "";
  const activeBoard = jiraBoards.find((board) => board.id === activeBoardId) || null;
  const quickTransitionStatus =
    activeBoard?.quickTransitionStatus?.trim() || DEFAULT_QUICK_TRANSITION_STATUS;

  // Cambiar de tablero desde la barra lateral: se guarda y se recarga lo que se está viendo.
  const handleBoardSwitch = useCallback(
    async (boardId: string) => {
      if (!boardId || boardId === activeBoardId) return;
      try {
        const res = await api.updateSettings({ jira: { activeBoardId: boardId } });
        setSettings(res.settings);
        handleJiraConnectionSaved();
        setSettingsPanelKey((value) => value + 1);
        const board = res.settings.jira.boards.find((item) => item.id === res.settings.jira.activeBoardId);
        notify(`Tablero activo: ${board?.name || boardId}`, "success");
        if (view === "jira:sprint") {
          loadJiraSprint(null, false);
          loadJiraSprintsList();
        } else if (view === "jira:metrics") {
          loadJiraMetrics(false);
        } else if (view === "home:my-day") {
          loadMyDay(false);
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : "No se pudo cambiar de tablero", "error");
      }
    },
    [activeBoardId, handleJiraConnectionSaved, loadJiraMetrics, loadJiraSprint, loadJiraSprintsList, loadMyDay, notify, view]
  );

  // Mi día: cargar al entrar y refrescar al cambiar tareas (Jira queda en caché del servidor)
  useEffect(() => {
    if (view === "home:my-day") loadMyDay(false);
  }, [view, tasks, loadMyDay]);

  // Operational tasks helpers
  const operationalTasks = useMemo(
    () => tasks.filter((t) => (t.workType || "operativa") === "operativa"),
    [tasks]
  );

  const getTasksByMode = useCallback(
    (mode: string) => {
      const today = todayString();
      let items = operationalTasks;
      if (mode === "operational-today") {
        items = items.filter(
          (item) =>
            item.status !== "done" &&
            ((item.dueDate && item.dueDate <= today) ||
              (!item.dueDate && item.priority === "urgent"))
        );
      } else if (mode === "operational-overdue") {
        items = items.filter(
          (item) => item.status !== "done" && Boolean(item.dueDate && item.dueDate < today)
        );
      } else if (mode === "operational-done") {
        items = items.filter((item) => item.status === "done");
      } else {
        items = items.filter((item) => item.status !== "done");
      }
      return sortTasks(items);
    },
    [operationalTasks]
  );

  const getVaultByMode = useCallback(
    (mode: string) => {
      let items = vault;
      if (mode === "favorites") {
        items = items.filter((v) => v.favorite);
      } else if (mode !== "all") {
        items = items.filter((v) => v.type === mode);
      }
      return [...items].sort((a, b) => {
        if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
        return (b.lastUsedAt || "").localeCompare(a.lastUsedAt || "");
      });
    },
    [vault]
  );

  const navCounts = useMemo<Record<ViewKey, number | string>>(
    () => ({
      "tasks:operational-today": getTasksByMode("operational-today").length,
      "tasks:operational-overdue": getTasksByMode("operational-overdue").length,
      "tasks:operational-priority": getTasksByMode("operational-priority").length,
      "tasks:operational-all": getTasksByMode("operational-all").length,
      "tasks:operational-done": getTasksByMode("operational-done").length,
      "jira:sprint": jiraLoaded ? jiraIssues.length : "—",
      "jira:metrics": metrics?.history.length ? `${metrics.history.length}S` : "KPI",
      "vault:all": getVaultByMode("all").length,
      "vault:favorites": getVaultByMode("favorites").length,
      "vault:link": getVaultByMode("link").length,
      "vault:runbook": getVaultByMode("runbook").length,
      "vault:command": getVaultByMode("command").length,
      "vault:note": getVaultByMode("note").length,
      "settings:general": "",
      "home:my-day": (myDay?.jira?.attention.length || 0) + getTasksByMode("operational-overdue").length
    }),
    [getTasksByMode, getVaultByMode, jiraIssues.length, jiraLoaded, metrics?.history.length, myDay?.jira?.attention.length]
  );

  // Personas y tipo primero; el estado se aplica aparte para poder contar cuántas hay en cada grupo.
  const jiraIssuesBeforeStage = useMemo(() => {
    return jiraIssues.filter((issue) => {
      let assigneeOk = true;
      if (jiraAssigneeFilter === "__unassigned__") {
        assigneeOk = !issue.assignee || issue.assignee === "Sin asignar";
      } else if (jiraAssigneeFilter !== "all") {
        assigneeOk = issue.assignee === jiraAssigneeFilter;
      }

      const cat = getJiraTypeCategory(issue.issueType);
      const typeOk = jiraTypeFilter.length === 0 || jiraTypeFilter.includes(cat);
      return assigneeOk && typeOk;
    });
  }, [jiraIssues, jiraAssigneeFilter, jiraTypeFilter]);

  const filteredJiraIssues = useMemo(() => {
    if (jiraStageFilter === "all") return jiraIssuesBeforeStage;
    return jiraIssuesBeforeStage.filter((issue) => {
      const stage = getJiraIssueStage(issue);
      return jiraStageFilter === "open" ? stage !== "done" : stage === jiraStageFilter;
    });
  }, [jiraIssuesBeforeStage, jiraStageFilter]);

  const stageOptions = useMemo<DropdownOption[]>(() => {
    const counts: Record<string, number> = { dev: 0, qa: 0, blocked: 0, todo: 0, done: 0 };
    for (const issue of jiraIssuesBeforeStage) counts[getJiraIssueStage(issue)] += 1;
    const open = jiraIssuesBeforeStage.length - counts.done;
    return [
      { key: "all", label: "Todos los estados", badge: String(jiraIssuesBeforeStage.length) },
      { key: "open", label: "Sin terminar", badge: String(open) },
      ...JIRA_STAGE_FILTERS.map(({ key, label }) => ({ key, label, badge: String(counts[key]) }))
    ];
  }, [jiraIssuesBeforeStage]);

  const jiraFiltersActive =
    jiraAssigneeFilter !== "all" || jiraTypeFilter.length > 0 || jiraStageFilter !== "all";
  const clearJiraFilters = () => {
    setJiraAssigneeFilter("all");
    setJiraTypeFilter([]);
    setJiraStageFilter("all");
    setSelection(null);
  };

  const assigneeOptions = useMemo<DropdownOption[]>(() => {
    const names = [...new Set(jiraIssues.map((i) => i.assignee || "Sin asignar"))].sort((a, b) =>
      a.localeCompare(b)
    );
    return [
      { key: "all", label: "Todas las personas" },
      ...names.map((name) =>
        name === "Sin asignar"
          ? { key: "__unassigned__", label: "Sin asignar" }
          : { key: name, label: name }
      )
    ];
  }, [jiraIssues]);

  const sprintDropdownOptions = useMemo<DropdownOption[]>(() => {
    if (!jiraSprints.length) {
      return jiraSprint
        ? [
            {
              key: String(jiraSprint.id),
              label: jiraSprint.name,
              badge: jiraSprint.state === "active" ? "Activo" : jiraSprint.state
            }
          ]
        : [];
    }
    return jiraSprints.map((s) => ({
      key: String(s.id),
      label: s.name,
      badge: s.state === "active" ? "Activo" : s.state === "future" ? "Futuro" : "Cerrado"
    }));
  }, [jiraSprints, jiraSprint]);

  const myDisplayName = jiraUser?.displayName || null;
  const isMyFilterActive = Boolean(myDisplayName && jiraAssigneeFilter === myDisplayName);

  // Global search results
  const searchResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    const matchedTasks = tasks
      .filter((t) =>
        `${t.title} ${t.notes} ${t.project} ${t.jiraIssueKey || ""} ${t.tags.join(" ")}`
          .toLowerCase()
          .includes(q)
      )
      .map((item) => ({ kind: "task" as const, item }));
    const matchedJira = jiraIssues
      .filter((j) =>
        `${j.key} ${j.summary} ${j.status} ${j.assignee} ${j.issueType} ${jiraNotes[j.key]?.content || ""}`
          .toLowerCase()
          .includes(q)
      )
      .map((item) => ({ kind: "jira" as const, item }));
    const matchedVault = vault
      .filter((v) =>
        `${v.title} ${v.content} ${v.type} ${v.tags.join(" ")}`.toLowerCase().includes(q)
      )
      .map((item) => ({ kind: "vault" as const, item }));
    return [...matchedTasks, ...matchedJira, ...matchedVault];
  }, [search, tasks, jiraIssues, jiraNotes, vault]);

  // CRUD handlers
  const handleChangeTaskStatus = async (task: Task, nextStatus: TaskStatus) => {
    if (nextStatus === task.status) return;
    try {
      await api.updateTask(task.id, { ...task, status: nextStatus });
      const message =
        nextStatus === "done"
          ? "Tarea marcada como hecha"
          : task.status === "done"
            ? `Tarea reabierta · ${STATUS_LABELS[nextStatus]}`
            : `Estado: ${STATUS_LABELS[nextStatus]}`;
      notify(message, "success");
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Error actualizando tarea", "error");
    }
  };

  const handleSaveTask = async (id: string | null, payload: Partial<Task>) => {
    try {
      if (id) {
        await api.updateTask(id, payload);
        setSelection({ kind: "task", id });
        notify("Tarea actualizada", "success");
      } else {
        const created = await api.createTask(payload);
        setDraftTask(null);
        setSelection({ kind: "task", id: created.id });
        notify("Tarea creada", "success");
      }
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo guardar", "error");
    }
  };

  const handleDeleteTask = async (task: Task) => {
    try {
      await api.deleteTask(task.id);
      if (selection?.kind === "task" && selection.id === task.id) {
        setSelection(null);
        setDraftTask(null);
      }
      notify("Tarea eliminada", "info");
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Error eliminando tarea", "error");
    }
  };

  const handleSaveVault = async (id: string | null, payload: Partial<VaultEntry>) => {
    try {
      if (id) {
        await api.updateVault(id, payload);
        setSelection({ kind: "vault", id });
        notify("Recurso actualizado", "success");
      } else {
        const created = await api.createVault(payload);
        setDraftVault(null);
        setSelection({ kind: "vault", id: created.id });
        notify("Recurso guardado", "success");
      }
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Error guardando recurso", "error");
    }
  };

  const handleDeleteVault = async (entry: VaultEntry) => {
    try {
      await api.deleteVault(entry.id);
      if (selection?.kind === "vault" && selection.id === entry.id) {
        setSelection(null);
        setDraftVault(null);
      }
      notify("Recurso eliminado", "info");
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Error eliminando recurso", "error");
    }
  };

  const handleMarkVaultUsed = async (entry: VaultEntry) => {
    try {
      await api.updateVault(entry.id, { ...entry, lastUsedAt: new Date().toISOString() });
      await loadData();
    } catch {}
  };

  const handleCreateTaskFromJira = async (issue: JiraIssue) => {
    try {
      const created = await api.createTask({
        title: `Seguimiento operativo · ${issue.key}`,
        notes: `Historia: ${issue.summary}`,
        priority: "medium",
        status: "todo",
        dueDate: null,
        project: jiraSprint?.name || "Sprint",
        tags: ["operativa", "jira"],
        workType: "operativa",
        jiraIssueKey: issue.key
      });
      setView("tasks:operational-all");
      setDraftTask(null);
      setSelection({ kind: "task", id: created.id });
      notify(`Tarea creada para ${issue.key}`, "success");
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "No se pudo crear la tarea", "error");
    }
  };

  const handleRefreshJiraDetail = async (key: string) => {
    setJiraDetailLoading(true);
    try {
      const detail = await api.getJiraIssue(key);
      setJiraDetails((prev) => ({ ...prev, [key]: detail }));
      notify(`Detalle de ${key} actualizado`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Error actualizando detalle", "error");
    } finally {
      setJiraDetailLoading(false);
    }
  };

  const handleRequestQuickJiraTransition = useCallback(
    (issue: JiraIssue) => {
      setPendingJiraTransition({
        mode: "quick",
        issue,
        targetStatus: quickTransitionStatus
      });
    },
    [quickTransitionStatus]
  );

  const handleRequestExplicitJiraTransition = useCallback(
    (issue: JiraIssue, transition: JiraTransition) => {
      setPendingJiraTransition({ mode: "explicit", issue, transition });
    },
    []
  );

  const handleConfirmJiraTransition = useCallback(
    async (issue: JiraIssue, transition: JiraTransition) => {
      const result = await api.transitionJiraIssue(issue.key, transition.id);
      const nextStatus = result.status || transition.toStatus;
      const nextStage = result.stage || undefined;
      const nextUpdated = result.updated || new Date().toISOString();

      setJiraIssues((prev) =>
        prev.map((item) =>
          item.key === issue.key
            ? { ...item, status: nextStatus, stage: nextStage ?? item.stage, updated: nextUpdated }
            : item
        )
      );
      setJiraDetails((prev) => {
        const existing = prev[issue.key];
        if (!existing) return prev;
        return {
          ...prev,
          [issue.key]: {
            ...existing,
            status: nextStatus,
            stage: nextStage ?? existing.stage,
            updated: nextUpdated
          }
        };
      });

      setMetrics(null);
      if (myDay || view === "home:my-day") {
        void loadMyDay(true);
      }
      if (view === "jira:metrics") {
        void loadJiraMetrics(true);
      }
      notify(`${issue.key} movida a «${nextStatus}»`, "success");
    },
    [loadJiraMetrics, loadMyDay, myDay, notify, view]
  );

  const handleRequestJiraFlag = useCallback((issue: JiraIssue, flagged: boolean) => {
    setPendingJiraFlag({ issue, flagged });
  }, []);

  const handleConfirmJiraFlag = useCallback(
    async (issue: JiraIssue, flagged: boolean, reason: string) => {
      const result = await api.setJiraIssueFlag(issue.key, flagged, reason);
      const nextUpdated = result.updated || new Date().toISOString();

      setJiraIssues((prev) =>
        prev.map((item) =>
          item.key === issue.key ? { ...item, flagged: result.flagged, updated: nextUpdated } : item
        )
      );
      setJiraDetails((prev) => {
        const existing = prev[issue.key];
        if (!existing) return prev;
        return {
          ...prev,
          [issue.key]: {
            ...existing,
            flagged: result.flagged,
            updated: nextUpdated,
            comments: result.comment ? [...existing.comments, result.comment] : existing.comments
          }
        };
      });

      setMetrics(null);
      if (myDay || view === "home:my-day") {
        void loadMyDay(true);
      }
      if (view === "jira:metrics") {
        void loadJiraMetrics(true);
      }
      notify(
        result.flagged
          ? `${issue.key} marcada con impedimento en Jira`
          : `Impedimento quitado en ${issue.key}`,
        "success"
      );
    },
    [loadJiraMetrics, loadMyDay, myDay, notify, view]
  );

  const handleAddJiraComment = useCallback(
    async (key: string, body: string) => {
      try {
        const created = await api.addJiraComment(key, body);
        setJiraDetails((prev) => {
          const existing = prev[key];
          if (!existing) return prev;
          return {
            ...prev,
            [key]: {
              ...existing,
              comments: [...existing.comments, created]
            }
          };
        });
        notify(`Comentario publicado en ${key}`, "success");
      } catch (err) {
        notify(err instanceof Error ? err.message : "No se pudo publicar el comentario en Jira", "error");
        throw err;
      }
    },
    [notify]
  );

  const handleSaveJiraPrivateNote = useCallback(
    async (key: string, content: string) => {
      try {
        const res = await api.saveJiraPrivateNote(key, content);
        setJiraNotes((prev) => {
          const next = { ...prev };
          if (res.note) next[res.key] = res.note;
          else delete next[res.key];
          return next;
        });
      } catch (err) {
        notify(err instanceof Error ? err.message : "No se pudo guardar la nota privada", "error");
        throw err;
      }
    },
    [notify]
  );

  const handleCreateJiraReminder = useCallback(
    async (payload: ReminderInput) => {
      try {
        const created = await api.createReminder(payload);
        setReminders((prev) => [...prev, created]);
        notify("Seguimiento programado", "success");
      } catch (err) {
        notify(err instanceof Error ? err.message : "No se pudo programar el seguimiento", "error");
        throw err;
      }
    },
    [notify]
  );

  const handleDeleteJiraReminder = useCallback(
    async (id: string) => {
      try {
        await api.deleteReminder(id);
        setReminders((prev) => prev.filter((item) => item.id !== id));
        notify("Seguimiento eliminado", "info");
      } catch (err) {
        notify(err instanceof Error ? err.message : "No se pudo eliminar el seguimiento", "error");
      }
    },
    [notify]
  );

  const importBackup = async (raw: string): Promise<boolean> => {
    try {
      await api.importData(raw);
      setSelection(null);
      notify("Respaldo importado correctamente", "success");
      await loadData();
      // Vuelve a montar Configuración para que muestre los ajustes del respaldo.
      setSettingsPanelKey((value) => value + 1);
      return true;
    } catch (err) {
      notify(err instanceof Error ? err.message : "Error importando archivo", "error");
      return false;
    }
  };

  const openBackupSettings = useCallback(() => {
    handleViewChange("settings:general");
    window.setTimeout(() => {
      document.getElementById("settings-backups")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 350);
  }, [handleViewChange]);

  // Resizer drag logic (drag left widens editor, drag right narrows)
  const handleResizerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (window.matchMedia("(max-width: 1024px)").matches) return;
    event.preventDefault();
    document.body.classList.add("is-resizing");
    const startX = event.clientX;
    const startWidth = editorWidth;

    const onMove = (moveEvent: PointerEvent) => {
      const layoutWidth = layoutRef.current?.clientWidth || window.innerWidth;
      const maxAllowed = Math.max(300, Math.min(720, layoutWidth - 236 - 8 - 340));
      const next = Math.max(300, Math.min(maxAllowed, startWidth + (startX - moveEvent.clientX)));
      setEditorWidth(next);
      localStorage.setItem("task-vault-editor-width", String(Math.round(next)));
    };

    const onUp = () => {
      document.body.classList.remove("is-resizing");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Resolve active detail entity
  const selectedTask =
    selection?.kind === "task"
      ? selection.id === null
        ? draftTask
        : tasks.find((t) => t.id === selection.id) || null
      : null;

  const selectedVault =
    selection?.kind === "vault"
      ? selection.id === null
        ? draftVault
        : vault.find((v) => v.id === selection.id) || null
      : null;

  const selectedJiraIssue =
    selection?.kind === "jira"
      ? jiraIssues.find((i) => i.key === selection.id) ||
        myDay?.jira?.openIssues.find((i) => i.key === selection.id) ||
        metrics?.history
          .flatMap((h) => h.issues || [])
          .find((i) => i.key === selection.id) ||
        null
      : null;

  const detailMode: "empty" | "task" | "vault" | "jira" = selectedTask
    ? "task"
    : selectedVault
      ? "vault"
      : selectedJiraIssue
        ? "jira"
        : "empty";

  const closeDetail = () => {
    setSelection(null);
    setDraftTask(null);
    setDraftVault(null);
  };

  const [scope, mode] = view.split(":");
  const isMetricsView = view === "jira:metrics" && !search.trim();
  const isSettingsView = view === "settings:general" && !search.trim();
  const isMyDayView = view === "home:my-day" && !search.trim();

  const currentTasks = scope === "tasks" ? getTasksByMode(mode) : [];
  const currentVault = scope === "vault" ? getVaultByMode(mode) : [];

  const listHeaderTitle = search.trim()
    ? `Búsqueda: "${search.trim()}"`
    : scope === "tasks"
      ? TASK_TITLES[mode]
      : scope === "jira"
        ? jiraSprint
          ? `Sprint · ${jiraSprint.name}`
          : "Sprint (Jira)"
        : VAULT_TITLES[mode];

  const listCountText = search.trim()
    ? `${searchResults.length}`
    : scope === "tasks"
      ? `${currentTasks.length}`
      : scope === "jira"
        ? jiraLoading
          ? "…"
          : filteredJiraIssues.length === jiraIssues.length
            ? `${jiraIssues.length}`
            : `${filteredJiraIssues.length} de ${jiraIssues.length}`
        : `${currentVault.length}`;

  const renderJiraCard = (issue: JiraIssue) => {
    const active = selection?.kind === "jira" && selection.id === issue.key;
    const level = getJiraPrioritySignal(issue.priority);
    const typeCat = getJiraTypeCategory(issue.issueType);
    const statusCat = getJiraStatusCategory(issue.status);
    const sp = getStoryPointsValue(issue.storyPoints);

    const accentBar =
      level === "high"
        ? "bg-red-500"
        : level === "medium"
          ? "bg-amber-500"
          : level === "low"
            ? "bg-emerald-500"
            : "bg-slate-400";

    const signalDot =
      level === "high"
        ? "bg-red-500 shadow-[0_0_0_3px_rgba(239,68,68,0.22)]"
        : level === "medium"
          ? "bg-amber-500 shadow-[0_0_0_3px_rgba(245,158,11,0.22)]"
          : level === "low"
            ? "bg-emerald-500 shadow-[0_0_0_3px_rgba(34,197,94,0.22)]"
            : "bg-slate-400";

    const typeClass =
      typeCat === "bug"
        ? "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400"
        : typeCat === "story"
          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
          : "border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400";

    const statusClass =
      statusCat === "done"
        ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
        : statusCat === "progress"
          ? "border-[var(--primary-border)] bg-[var(--primary-soft)] text-[var(--primary)]"
          : statusCat === "waiting"
            ? "border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300"
            : "border-[var(--line)] bg-[var(--panel-soft)] text-[var(--text-secondary)]";

    const prioClass =
      level === "high"
        ? "border-red-500/35 bg-red-500/12 text-red-600 dark:text-red-400"
        : level === "medium"
          ? "border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300"
          : level === "low"
            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
            : "border-[var(--line)] bg-[var(--panel-soft)] text-[var(--muted)]";

    const openIssue = () => {
      setDraftTask(null);
      setDraftVault(null);
      setSelection({ kind: "jira", id: issue.key });
    };

    const alreadyQuickTarget =
      normalizeStatusLabel(issue.status) === normalizeStatusLabel(quickTransitionStatus);
    const privateNoteText = jiraNotes[issue.key]?.content?.trim() || "";
    const issueHasReminder = reminders.some(
      (item) => item.enabled && item.jiraIssueKey === issue.key
    );

    // div con rol de botón: dentro van los botones de copiar, y un <button> no puede contener otros.
    return (
      <SwipeToTransition
        key={issue.key}
        targetLabel={quickTransitionStatus}
        disabled={alreadyQuickTarget}
        onTrigger={() => handleRequestQuickJiraTransition(issue)}
        className="shrink-0"
      >
        <div
          role="button"
          tabIndex={0}
          aria-label={`${issue.key} · ${issue.summary}`}
          onClick={openIssue}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              openIssue();
            }
          }}
          className={cn(
            "group relative w-full cursor-pointer overflow-hidden rounded-xl border bg-[var(--card-bg)] py-3.5 pl-4 pr-3.5 text-left shadow-sm outline-none transition hover:bg-[var(--card-hover)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]",
            active
              ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--card-bg)_92%,var(--primary)_8%)] ring-1 ring-[var(--primary)] shadow-md"
              : "border-[var(--line)] hover:border-[var(--line-strong)] hover:shadow-md"
          )}
        >
          <span className={cn("absolute inset-y-0 left-0 w-1", accentBar)} aria-hidden="true" />

          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex min-h-5 items-center gap-2">
                <span className="font-mono text-[12px] font-bold text-[var(--primary)]">{issue.key}</span>
                <CopyActions
                  issueKey={issue.key}
                  title={issue.summary}
                  onCopied={notify}
                  className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
                />
              </div>
              <div className="mt-0.5 line-clamp-2 text-[15px] font-semibold leading-snug text-[var(--text)]">
                {issue.summary}
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
              <span
                className={cn(
                  "rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider",
                  typeClass
                )}
              >
                {issue.issueType || "Issue"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className={cn("h-2 w-2 rounded-full", signalDot)} />
                <span
                  className={cn(
                    "rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider",
                    prioClass
                  )}
                >
                  {issue.priority || "Sin prioridad"}
                </span>
              </span>
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  "rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide",
                  statusClass
                )}
              >
                {issue.status || "Sin estado"}
              </span>
              {issue.flagged && (
                <span className="inline-flex items-center gap-1 rounded-md border border-red-500/40 bg-red-500/12 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-red-600 dark:text-red-400">
                  <Flag className="h-3 w-3 fill-current" />
                  Impedimento
                </span>
              )}
              <span className="rounded-md border border-blue-500/35 bg-blue-500/12 px-2 py-0.5 text-[11px] font-bold text-blue-600 dark:text-blue-400">
                {sp === null ? "— SP" : `${sp} SP`}
              </span>
              {privateNoteText && (
                <span
                  title={`Nota privada: ${privateNoteText.slice(0, 140)}`}
                  className="inline-flex items-center gap-1 rounded-md border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-300"
                >
                  <StickyNote className="h-3 w-3" />
                  <span>Nota</span>
                </span>
              )}
              {issueHasReminder && (
                <span
                  title="Tiene un seguimiento programado"
                  className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300"
                >
                  <Bell className="h-3 w-3" />
                </span>
              )}
            </div>

            <span className="inline-flex max-w-[240px] items-center gap-1.5 text-[var(--muted)]">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[var(--primary-border)] bg-[var(--primary-soft)] text-[10px] font-bold text-[var(--primary)]">
                {getInitials(issue.assignee)}
              </span>
              <span className="truncate text-[12.5px] font-medium">{issue.assignee || "Sin asignar"}</span>
            </span>
          </div>
        </div>
      </SwipeToTransition>
    );
  };

  const renderVaultCard = (entry: VaultEntry) => {
    const active = selection?.kind === "vault" && selection.id === entry.id;
    const preview = (entry.meta?.url || entry.content || "").replace(/\s+/g, " ").trim();
    const url = entry.meta?.url?.trim() || (entry.type === "link" ? entry.content.trim() : "");
    const canOpenUrl = /^(https?|smb):\/\/[^\s/]+/i.test(url) && !/\s/.test(url);
    return (
      <SwipeToDelete
        key={entry.id}
        active={active}
        onSelect={() => {
          setDraftTask(null);
          setDraftVault(null);
          setSelection({ kind: "vault", id: entry.id });
        }}
        onDelete={() => handleDeleteVault(entry)}
      >
        <span className="absolute inset-y-0 left-0 w-1 bg-[var(--primary)]/60" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3">
          <span className="line-clamp-1 text-[15px] font-semibold text-[var(--text)]">
            {entry.title}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1.5">
            {canOpenUrl && (
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                data-no-swipe
                onClick={(event) => event.stopPropagation()}
                aria-label={`Abrir ${entry.title}`}
                title={`Abrir ${entry.title}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--primary)] transition hover:bg-[var(--primary-soft)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--primary)]"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
            )}
            <span className="rounded-md border border-[var(--line)] bg-[var(--panel-soft)] px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              {VAULT_TYPE_LABELS[entry.type] || entry.type}
            </span>
            {entry.favorite && <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />}
          </span>
        </div>
        {preview && (
          <div className="mt-1 truncate text-[13px] text-[var(--muted)]">{preview}</div>
        )}
        <div className="mt-2 truncate text-[12px] text-[var(--muted)]">
          {entry.tags.length ? entry.tags.map((t) => `#${t}`).join("  ") : "Sin etiquetas"}
        </div>
      </SwipeToDelete>
    );
  };

  const sprintDaysLeft = daysRemaining(jiraSprint?.endDate);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      {/* Topbar */}
      <header className="z-30 grid h-[60px] shrink-0 grid-cols-[236px_minmax(200px,1fr)_auto] items-center gap-3.5 border-b border-[var(--line)] bg-[var(--chrome)] px-4 max-lg:grid-cols-[auto_1fr_auto]">
        <div className="flex min-w-0 items-center gap-2.5">
          <WorkDeckLogo className="h-8 w-8 shrink-0 rounded-xl shadow-md shadow-blue-500/25" />
          <div className="min-w-0">
            <div className="truncate text-[14.5px] font-bold leading-tight tracking-tight">
              WorkDeck
            </div>
            <div className="hidden truncate text-[11px] text-[var(--muted)] lg:block">
              Local · Privado · Jira
            </div>
          </div>
        </div>

        <div className="relative flex w-full max-w-xl items-center">
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--muted)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar lista o pulsa ⌘K para búsqueda rápida..."
            className="h-9 w-full rounded-xl border border-[var(--line)] bg-[var(--panel-soft)] pl-9 pr-14 text-[13px] text-[var(--text)] placeholder:text-[var(--muted)] transition focus:border-[var(--primary)] focus:bg-[var(--panel)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/25"
          />
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="absolute right-2 rounded-md border border-[var(--line)] bg-[var(--panel)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--muted)] transition hover:border-[var(--line-strong)] hover:text-[var(--text)]"
            title="Abrir paleta de comandos (⌘K)"
          >
            ⌘K
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={startNewTask}
            title="Nueva tarea (N)"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-b from-[var(--primary)] to-[var(--primary-strong)] px-3 text-xs font-semibold text-white shadow-sm shadow-blue-600/25 transition hover:brightness-110"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tarea</span>
          </button>

          <button
            type="button"
            onClick={startNewVault}
            title="Nuevo recurso (V)"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--line-strong)] bg-[var(--panel-soft)] px-2.5 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--card-hover)]"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Recurso</span>
          </button>

          <div className="mx-1 h-5 w-px bg-[var(--line)]" />

          <NotificationBell
            items={notifications.items}
            unread={notifications.unread}
            permission={notifications.permission}
            onRequestPermission={() => {
              notifications.requestPermission().then((result) => {
                if (result === "granted") notify("Avisos del navegador activados", "success");
              });
            }}
            onOpen={notifications.open}
            onMarkAllRead={() => {
              notifications.markAllRead().catch(() => notify("No se pudo marcar como leído", "error"));
            }}
            onClear={() => {
              notifications.clear().catch(() => notify("No se pudieron borrar", "error"));
            }}
            onSnooze={(item, minutes) => {
              notifications
                .snooze(item.id, minutes)
                .then(() => notify("Te lo recordaré más tarde", "success"))
                .catch(() => notify("No se pudo posponer", "error"));
            }}
            onManage={openNotificationSettings}
          />

          <button
            type="button"
            onClick={() => handleViewChange("settings:general")}
            title="Configuración"
            aria-label="Abrir configuración"
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-lg transition hover:bg-[var(--panel-soft)] hover:text-[var(--text)]",
              view === "settings:general" ? "text-[var(--primary)]" : "text-[var(--muted)]"
            )}
          >
            <Settings className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            title={theme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
            aria-label="Cambiar tema"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div ref={layoutRef} className="flex min-h-0 flex-1 overflow-hidden">
        {/* Sidebar */}
        <aside className="flex w-[236px] shrink-0 flex-col overflow-y-auto border-r border-[var(--line)] bg-[var(--chrome)] px-2.5 py-3.5 max-lg:w-[200px]">
          <div className="px-2.5 pb-2.5 text-[10.5px] font-bold uppercase tracking-widest text-[var(--muted)]">
            Espacio de trabajo
          </div>

          {/* Mi día */}
          <button
            type="button"
            onClick={() => handleViewChange("home:my-day")}
            className={cn(
              "mb-2 flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[13px] font-semibold transition",
              isMyDayView
                ? "border-[var(--primary-border)] bg-[var(--primary-soft)] text-[var(--primary)]"
                : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
            )}
          >
            <Sunrise className="h-4 w-4 text-orange-500" />
            <span>Mi día</span>
            {Number(navCounts["home:my-day"]) > 0 && (
              <span
                className={cn(
                  "ml-auto min-w-[22px] rounded-full px-1.5 py-0.5 text-center text-[10.5px] font-bold",
                  isMyDayView ? "bg-[var(--primary)] text-white" : "bg-red-500/15 text-red-500"
                )}
                title="Elementos que necesitan tu atención"
              >
                {navCounts["home:my-day"]}
              </span>
            )}
          </button>

          {/* Group: Mis tareas */}
          <div className="mb-1.5">
            <button
              type="button"
              onClick={() => setOpenGroups((g) => ({ ...g, tasks: !g.tasks }))}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] font-semibold text-[var(--text-secondary)] transition hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
            >
              <CalendarCheck2 className="h-4 w-4 text-[var(--primary)]" />
              <span>Mis tareas</span>
              <ChevronRight
                className={cn(
                  "ml-auto h-3.5 w-3.5 text-[var(--muted)] transition-transform",
                  openGroups.tasks && "rotate-90"
                )}
              />
            </button>
            {openGroups.tasks && (
              <div className="mt-0.5 grid gap-0.5 pl-2.5">
                {TASK_FILTERS.map((item) => {
                  const active = view === item.view && !search.trim();
                  const count = navCounts[item.view];
                  const isAlert =
                    item.view === "tasks:operational-overdue" && typeof count === "number" && count > 0;
                  return (
                    <button
                      key={item.view}
                      type="button"
                      onClick={() => handleViewChange(item.view)}
                      className={cn(
                        "flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-[13px] transition",
                        active
                          ? "border-[var(--primary-border)] bg-[var(--primary-soft)] font-semibold text-[var(--primary)]"
                          : "border-transparent text-[var(--muted)] hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
                      )}
                    >
                      <span>{item.label}</span>
                      <span
                        className={cn(
                          "min-w-[22px] rounded-full px-1.5 py-0.5 text-center text-[10.5px] font-bold",
                          active
                            ? "bg-[var(--primary)] text-white"
                            : isAlert
                              ? "bg-red-500/15 text-red-500"
                              : "bg-[var(--panel-soft)] text-[var(--muted)]"
                        )}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Group: Sprint (Jira) */}
          <div className="mb-1.5">
            <button
              type="button"
              onClick={() => setOpenGroups((g) => ({ ...g, jira: !g.jira }))}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] font-semibold text-[var(--text-secondary)] transition hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
            >
              <Zap className="h-4 w-4 text-amber-500" />
              <span>Sprint (Jira)</span>
              <ChevronRight
                className={cn(
                  "ml-auto h-3.5 w-3.5 text-[var(--muted)] transition-transform",
                  openGroups.jira && "rotate-90"
                )}
              />
            </button>
            {openGroups.jira && (
              <div className="mt-0.5 grid gap-0.5 pl-2.5">
                {jiraBoards.length > 1 ? (
                  <label className="mb-1 block">
                    <span className="sr-only">Tablero activo</span>
                    <select
                      value={activeBoardId}
                      onChange={(e) => handleBoardSwitch(e.target.value)}
                      title="Tablero activo"
                      className="w-full truncate rounded-lg border border-[var(--line)] bg-[var(--panel-soft)] px-2 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--line-strong)] focus:border-[var(--primary)] focus:outline-none"
                    >
                      {jiraBoards.map((board) => (
                        <option key={board.id} value={board.id}>
                          {board.name || `Tablero ${board.id}`}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : jiraBoards.length === 1 ? (
                  <div
                    className="mb-0.5 truncate px-2.5 text-[11.5px] text-[var(--muted)]"
                    title={`Tablero activo: ${jiraBoards[0].name || jiraBoards[0].id}`}
                  >
                    {jiraBoards[0].name || `Tablero ${jiraBoards[0].id}`}
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={() => handleViewChange("jira:sprint")}
                  className={cn(
                    "flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-[13px] transition",
                    view === "jira:sprint" && !search.trim()
                      ? "border-[var(--primary-border)] bg-[var(--primary-soft)] font-semibold text-[var(--primary)]"
                      : "border-transparent text-[var(--muted)] hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
                  )}
                >
                  <span>Historias activas</span>
                  <span
                    className={cn(
                      "min-w-[22px] rounded-full px-1.5 py-0.5 text-center text-[10.5px] font-bold",
                      view === "jira:sprint" && !search.trim()
                        ? "bg-[var(--primary)] text-white"
                        : "bg-[var(--panel-soft)] text-[var(--muted)]"
                    )}
                  >
                    {navCounts["jira:sprint"]}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleViewChange("jira:metrics")}
                  className={cn(
                    "flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-[13px] transition",
                    view === "jira:metrics" && !search.trim()
                      ? "border-[var(--primary-border)] bg-[var(--primary-soft)] font-semibold text-[var(--primary)]"
                      : "border-transparent text-[var(--muted)] hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
                  )}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <BarChart3 className="h-3.5 w-3.5" />
                    <span>Métricas</span>
                  </span>
                  <span
                    className={cn(
                      "min-w-[22px] rounded-full px-1.5 py-0.5 text-center text-[10.5px] font-bold",
                      view === "jira:metrics" && !search.trim()
                        ? "bg-[var(--primary)] text-white"
                        : "bg-[var(--panel-soft)] text-[var(--muted)]"
                    )}
                  >
                    {navCounts["jira:metrics"]}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Group: Recursos */}
          <div className="mb-1.5">
            <button
              type="button"
              onClick={() => setOpenGroups((g) => ({ ...g, vault: !g.vault }))}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] font-semibold text-[var(--text-secondary)] transition hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
            >
              <BookOpen className="h-4 w-4 text-emerald-500" />
              <span>Recursos</span>
              <ChevronRight
                className={cn(
                  "ml-auto h-3.5 w-3.5 text-[var(--muted)] transition-transform",
                  openGroups.vault && "rotate-90"
                )}
              />
            </button>
            {openGroups.vault && (
              <div className="mt-0.5 grid gap-0.5 pl-2.5">
                {VAULT_FILTERS.map((item) => {
                  const active = view === item.view && !search.trim();
                  return (
                    <button
                      key={item.view}
                      type="button"
                      onClick={() => handleViewChange(item.view)}
                      className={cn(
                        "flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-[13px] transition",
                        active
                          ? "border-[var(--primary-border)] bg-[var(--primary-soft)] font-semibold text-[var(--primary)]"
                          : "border-transparent text-[var(--muted)] hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
                      )}
                    >
                      <span>{item.label}</span>
                      <span
                        className={cn(
                          "min-w-[22px] rounded-full px-1.5 py-0.5 text-center text-[10.5px] font-bold",
                          active
                            ? "bg-[var(--primary)] text-white"
                            : "bg-[var(--panel-soft)] text-[var(--muted)]"
                        )}
                      >
                        {navCounts[item.view]}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => handleViewChange("settings:general")}
            className={cn(
              "mt-auto mb-2 flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[13px] transition",
              view === "settings:general" && !search.trim()
                ? "border-[var(--primary-border)] bg-[var(--primary-soft)] font-semibold text-[var(--primary)]"
                : "border-transparent font-semibold text-[var(--text-secondary)] hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
            )}
          >
            <Settings className="h-4 w-4" />
            <span>Configuración</span>
          </button>

          <div className="grid gap-1.5 border-t border-[var(--line)] px-2.5 pt-3 text-[11px] text-[var(--muted)]">
            <div className="flex items-center justify-between">
              <span>Paleta rápida</span>
              <kbd className="rounded border border-[var(--line)] bg-[var(--panel-soft)] px-1.5 py-0.5 font-semibold text-[var(--text-secondary)]">
                ⌘K
              </kbd>
            </div>
            <div className="flex items-center justify-between">
              <span>Mi día</span>
              <kbd className="rounded border border-[var(--line)] bg-[var(--panel-soft)] px-1.5 py-0.5 font-semibold text-[var(--text-secondary)]">
                H
              </kbd>
            </div>
            <div className="flex items-center justify-between">
              <span>Nueva tarea</span>
              <kbd className="rounded border border-[var(--line)] bg-[var(--panel-soft)] px-1.5 py-0.5 font-semibold text-[var(--text-secondary)]">
                N
              </kbd>
            </div>
            <div className="flex items-center justify-between">
              <span>Nuevo recurso</span>
              <kbd className="rounded border border-[var(--line)] bg-[var(--panel-soft)] px-1.5 py-0.5 font-semibold text-[var(--text-secondary)]">
                V
              </kbd>
            </div>
          </div>
        </aside>

        {/* Main Content: Settings, Metrics Dashboard OR List + Detail Split */}
        {isSettingsView ? (
          <SettingsPanel
            key={settingsPanelKey}
            onImportData={importBackup}
            onNotify={notify}
            onSettingsSaved={handleSettingsSaved}
            onJiraConnectionSaved={handleJiraConnectionSaved}
          />
        ) : isMetricsView || isMyDayView ? (
          <>
            {isMyDayView ? (
              <MyDayView
                myDay={myDay}
                loading={myDayLoading}
                error={myDayError}
                tasks={operationalTasks}
                vault={vault}
                jiraNotes={jiraNotes}
                reminders={reminders}
                selectedTaskId={selection?.kind === "task" ? selection.id : null}
                onRefresh={() => loadMyDay(true)}
                onSelectTask={(task) => {
                  setDraftTask(null);
                  setDraftVault(null);
                  setSelection({ kind: "task", id: task.id });
                }}
                onChangeTaskStatus={handleChangeTaskStatus}
                onDeleteTask={handleDeleteTask}
                onNewTask={startNewTask}
                onInspectIssue={(issue) => {
                  setDraftTask(null);
                  setDraftVault(null);
                  setSelection({ kind: "jira", id: issue.key });
                }}
                onQuickTransitionIssue={handleRequestQuickJiraTransition}
                quickTransitionStatus={quickTransitionStatus}
                onOpenVault={(entry) => {
                  setDraftTask(null);
                  setDraftVault(null);
                  setSelection({ kind: "vault", id: entry.id });
                  handleMarkVaultUsed(entry);
                }}
                onUseVault={handleMarkVaultUsed}
                onShowAllToday={() => handleViewChange("tasks:operational-today")}
                onOpenSettings={() => handleViewChange("settings:general")}
                onNotify={notify}
              />
            ) : (
              <MetricsDashboard
                metrics={metrics}
                loading={metricsLoading}
                error={metricsError}
                onRefresh={() => loadJiraMetrics(true)}
                onInspectIssue={(issue) => {
                  setDraftTask(null);
                  setDraftVault(null);
                  setSelection({ kind: "jira", id: issue.key });
                }}
              />
            )}
            {detailMode !== "empty" && (
              <div
                className="fixed inset-0 z-40 flex justify-end bg-black/40 backdrop-blur-[1px]"
                onMouseDown={(e) => {
                  if (e.target === e.currentTarget) closeDetail();
                }}
              >
                <aside className="animate-pop-in h-full w-[min(480px,92vw)] border-l border-[var(--line-strong)] bg-[var(--panel)] shadow-2xl">
                  <DetailPanel
                    mode={detailMode}
                    task={selectedTask}
                    vault={selectedVault}
                    jiraIssue={selectedJiraIssue}
                    jiraDetail={selectedJiraIssue ? jiraDetails[selectedJiraIssue.key] || null : null}
                    jiraDetailLoading={jiraDetailLoading}
                    onClose={closeDetail}
                    onSaveTask={handleSaveTask}
                    onDeleteTask={handleDeleteTask}
                    onSaveVault={handleSaveVault}
                    onDeleteVault={handleDeleteVault}
                    onMarkVaultUsed={handleMarkVaultUsed}
                    onCreateTaskFromJira={handleCreateTaskFromJira}
                    onRefreshJiraDetail={handleRefreshJiraDetail}
                    onRequestJiraTransition={handleRequestExplicitJiraTransition}
                    onRequestJiraFlag={handleRequestJiraFlag}
                    onAddJiraComment={handleAddJiraComment}
                    jiraPrivateNote={selectedJiraIssue ? jiraNotes[selectedJiraIssue.key] || null : null}
                    jiraIssueReminders={
                      selectedJiraIssue
                        ? reminders.filter((item) => item.jiraIssueKey === selectedJiraIssue.key)
                        : []
                    }
                    onSaveJiraPrivateNote={handleSaveJiraPrivateNote}
                    onCreateJiraReminder={handleCreateJiraReminder}
                    onDeleteJiraReminder={handleDeleteJiraReminder}
                    quickTransitionStatus={quickTransitionStatus}
                    onNotify={notify}
                  />
                </aside>
              </div>
            )}
          </>
        ) : (
          <>
            <section className="flex min-w-0 flex-1 flex-col bg-[var(--list-bg)]">
              {/* List Header */}
              <div className="flex min-h-[52px] shrink-0 items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--chrome)] px-4 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <h1 className="truncate text-sm font-bold tracking-tight text-[var(--text)]">
                    {listHeaderTitle}
                  </h1>
                  <span className="shrink-0 rounded-full border border-[var(--line)] bg-[var(--panel-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)]">
                    {listCountText}
                  </span>
                  {scope === "jira" && !search.trim() && jiraSprint?.state === "active" && sprintDaysLeft !== null && (
                    <span
                      className="hidden shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 sm:inline-flex"
                      title={formatSprintDaysTooltip(jiraSprint.endDate)}
                    >
                      {sprintDaysLeft}d hábiles
                    </span>
                  )}
                </div>

                {scope === "jira" && !search.trim() && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleViewChange("jira:metrics")}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--primary-border)] bg-[var(--primary-soft)] px-2.5 text-xs font-semibold text-[var(--primary)] transition hover:brightness-110"
                    >
                      <BarChart3 className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Ver métricas</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        loadJiraSprint(selectedSprintId, true);
                        loadJiraSprintsList();
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--panel-soft)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--line-strong)] hover:text-[var(--text)]"
                    >
                      <RefreshCw className={cn("h-3.5 w-3.5", jiraLoading && "animate-spin")} />
                      <span className="hidden sm:inline">Actualizar</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Quick Filters Bar */}
              {!search.trim() && (
                <div className="relative z-20 flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--line)] bg-[var(--panel)] px-4 py-2.5">
                  {scope === "tasks" &&
                    TASK_FILTERS.map((f) => (
                      <button
                        key={f.view}
                        type="button"
                        onClick={() => handleViewChange(f.view)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-xs font-medium transition",
                          view === f.view
                            ? "border-[var(--primary-border)] bg-[var(--primary-soft)] font-semibold text-[var(--primary)]"
                            : "border-[var(--line)] text-[var(--muted)] hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
                        )}
                      >
                        {f.label}
                      </button>
                    ))}

                  {scope === "vault" &&
                    VAULT_FILTERS.map((f) => (
                      <button
                        key={f.view}
                        type="button"
                        onClick={() => handleViewChange(f.view)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-xs font-medium transition",
                          view === f.view
                            ? "border-[var(--primary-border)] bg-[var(--primary-soft)] font-semibold text-[var(--primary)]"
                            : "border-[var(--line)] text-[var(--muted)] hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
                        )}
                      >
                        {f.label}
                      </button>
                    ))}

                  {scope === "jira" && (
                    <>
                      {sprintDropdownOptions.length > 0 && (
                        <OverlayDropdown
                          label="Sprint"
                          options={sprintDropdownOptions}
                          value={String(selectedSprintId || jiraSprint?.id || "")}
                          onChange={(val) => {
                            const id = Number(val);
                            setSelection(null);
                            loadJiraSprint(id, false);
                          }}
                          searchable
                          searchPlaceholder="Buscar sprint por nombre..."
                          highlightActive={false}
                        />
                      )}

                      <OverlayDropdown
                        label="Responsable"
                        options={assigneeOptions}
                        value={jiraAssigneeFilter}
                        onChange={(val) => {
                          setJiraAssigneeFilter(val);
                          setSelection(null);
                        }}
                        searchable
                        searchPlaceholder="Buscar persona..."
                      />

                      <OverlayDropdown
                        label="Tipo"
                        options={TYPE_FILTER_OPTIONS}
                        multiple
                        value={jiraTypeFilter}
                        onChange={(val) => {
                          setJiraTypeFilter(val);
                          setSelection(null);
                        }}
                      />

                      <OverlayDropdown
                        label="Estado"
                        options={stageOptions}
                        value={jiraStageFilter}
                        onChange={(val) => {
                          setJiraStageFilter(val);
                          setSelection(null);
                        }}
                      />

                      {myDisplayName && (
                        <button
                          type="button"
                          onClick={() => {
                            setJiraAssigneeFilter(isMyFilterActive ? "all" : myDisplayName);
                            setSelection(null);
                          }}
                          className={cn(
                            "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition",
                            isMyFilterActive
                              ? "border-[var(--primary)] bg-[var(--primary)] text-white"
                              : "border-[var(--line)] bg-[var(--panel-soft)] text-[var(--text-secondary)] hover:border-[var(--line-strong)] hover:text-[var(--text)]"
                          )}
                        >
                          <User className="h-3.5 w-3.5" />
                          <span>Solo mías</span>
                        </button>
                      )}

                      {jiraFiltersActive && (
                        <button
                          type="button"
                          onClick={clearJiraFilters}
                          className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[var(--muted)] hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>Limpiar</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Scrollable List Cards */}
              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
                <div
                  className={cn(
                    "flex flex-col gap-2.5",
                    detailMode === "empty" && "mx-auto w-full max-w-5xl"
                  )}
                >
                {dataError && (
                  <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-500">
                    Error cargando datos: {dataError}
                  </div>
                )}

                {/* Global Search View */}
                {search.trim() ? (
                  searchResults.length === 0 ? (
                    <div className="flex flex-1 flex-col items-center justify-center py-14 text-center">
                      <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--panel)] text-[var(--muted)]">
                        <Search className="h-5 w-5" />
                      </div>
                      <div className="text-sm font-bold">Sin coincidencias</div>
                      <p className="mt-1 max-w-xs text-xs text-[var(--muted)]">
                        No se encontraron tareas, historias del sprint ni recursos con “{search}”.
                      </p>
                    </div>
                  ) : (
                    searchResults.map((result) => {
                      if (result.kind === "task") {
                        return (
                          <SwipeTaskCard
                            key={`s-task-${result.item.id}`}
                            task={result.item}
                            active={selection?.kind === "task" && selection.id === result.item.id}
                            onSelect={() => {
                              setDraftTask(null);
                              setDraftVault(null);
                              setSelection({ kind: "task", id: result.item.id });
                            }}
                            onChangeStatus={handleChangeTaskStatus}
                            onDelete={handleDeleteTask}
                          />
                        );
                      }
                      if (result.kind === "jira") {
                        return renderJiraCard(result.item);
                      }
                      return renderVaultCard(result.item);
                    })
                  )
                ) : scope === "tasks" ? (
                  currentTasks.length === 0 ? (
                    <div className="flex flex-1 flex-col items-center justify-center py-14 text-center">
                      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--panel)] text-emerald-500">
                        <CheckCircle2 className="h-5 w-5" />
                      </div>
                      <div className="text-sm font-bold">
                        {mode === "operational-today" ? "Todo al día por hoy" : "Sin tareas en esta vista"}
                      </div>
                      <p className="mt-1 max-w-xs text-xs text-[var(--muted)]">
                        {mode === "operational-today"
                          ? "Aquí aparecen tareas pendientes con fecha de hoy/vencida o urgentes sin fecha."
                          : "Crea una tarea o cambia de filtro para ver otros pendientes."}
                      </p>
                      <div className="mt-4 flex flex-wrap justify-center gap-2">
                        <button
                          type="button"
                          onClick={startNewTask}
                          className="rounded-lg bg-[var(--primary)] px-3.5 py-1.5 text-xs font-semibold text-white"
                        >
                          + Nueva tarea
                        </button>
                        {mode !== "operational-all" && (
                          <button
                            type="button"
                            onClick={() => handleViewChange("tasks:operational-all")}
                            className="rounded-lg border border-[var(--line-strong)] bg-[var(--panel)] px-3.5 py-1.5 text-xs font-medium text-[var(--text)]"
                          >
                            Ver todas
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    currentTasks.map((task) => (
                      <SwipeTaskCard
                        key={task.id}
                        task={task}
                        active={selection?.kind === "task" && selection.id === task.id}
                        onSelect={() => {
                          setDraftTask(null);
                          setDraftVault(null);
                          setSelection({ kind: "task", id: task.id });
                        }}
                        onChangeStatus={handleChangeTaskStatus}
                        onDelete={handleDeleteTask}
                      />
                    ))
                  )
                ) : scope === "jira" ? (
                  jiraLoading ? (
                    <div className="grid gap-2.5">
                      {[1, 2, 3, 4, 5].map((i) => (
                        <div
                          key={i}
                          className="h-24 animate-pulse rounded-xl border border-[var(--line)] bg-[var(--card-bg)]"
                        />
                      ))}
                    </div>
                  ) : jiraError ? (
                    <div className="flex flex-1 flex-col items-center justify-center py-14 text-center">
                      <div className="text-sm font-bold text-red-500">Error conectando con Jira</div>
                      <p className="mt-1 max-w-md text-xs text-[var(--muted)]">{jiraError}</p>
                      <button
                        type="button"
                        onClick={() => loadJiraSprint(selectedSprintId, true)}
                        className="mt-4 rounded-lg bg-[var(--primary)] px-4 py-1.5 text-xs font-semibold text-white"
                      >
                        Reintentar
                      </button>
                    </div>
                  ) : filteredJiraIssues.length === 0 ? (
                    <div className="flex flex-1 flex-col items-center justify-center py-14 text-center">
                      <div className="text-sm font-bold">Sin historias para mostrar</div>
                      <p className="mt-1 max-w-xs text-xs text-[var(--muted)]">
                        Prueba limpiando los filtros de responsable, tipo o estado, o selecciona otro sprint.
                      </p>
                      {jiraFiltersActive && (
                        <button
                          type="button"
                          onClick={clearJiraFilters}
                          className="mt-4 rounded-lg bg-[var(--primary)] px-3.5 py-1.5 text-xs font-semibold text-white"
                        >
                          Limpiar filtros
                        </button>
                      )}
                    </div>
                  ) : (
                    filteredJiraIssues.map(renderJiraCard)
                  )
                ) : currentVault.length === 0 ? (
                  <div className="flex flex-1 flex-col items-center justify-center py-14 text-center">
                    <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--panel)] text-emerald-500">
                      <BookOpen className="h-5 w-5" />
                    </div>
                    <div className="text-sm font-bold">Sin recursos en esta categoría</div>
                    <p className="mt-1 max-w-xs text-xs text-[var(--muted)]">
                      Guarda enlaces, comandos con variables, pasos o notas importantes.
                    </p>
                    <button
                      type="button"
                      onClick={startNewVault}
                      className="mt-4 rounded-lg bg-[var(--primary)] px-3.5 py-1.5 text-xs font-semibold text-white"
                    >
                      + {VAULT_CREATE_OPTIONS[view]?.label || (view === "vault:favorites" ? "Nuevo favorito" : "Nuevo recurso")}
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={startNewVault}
                      className={cn(
                        "group flex w-full shrink-0 items-center justify-between gap-2 rounded-xl border border-dashed px-3.5 py-2.5 text-left text-[13px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]",
                        selection?.kind === "vault" && selection.id === null
                          ? "border-[var(--primary-border)] bg-[var(--primary-soft)] text-[var(--primary)]"
                          : "border-[var(--line-strong)] bg-[var(--panel-soft)]/50 text-[var(--text-secondary)] hover:border-[var(--primary-border)] hover:bg-[var(--primary-soft)]/50 hover:text-[var(--primary)]"
                      )}
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--primary-soft)] text-[var(--primary)] transition group-hover:scale-105">
                          <Plus className="h-3.5 w-3.5" />
                        </span>
                        <span>
                          {VAULT_CREATE_OPTIONS[view]?.label ||
                            (view === "vault:favorites" ? "Nuevo favorito" : "Nuevo recurso")}
                        </span>
                      </span>
                      <kbd className="rounded border border-[var(--line)] bg-[var(--panel)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--muted)]">
                        V
                      </kbd>
                    </button>
                    {currentVault.map(renderVaultCard)}
                  </>
                )}
                </div>
              </div>
            </section>

            {detailMode !== "empty" && (
              /* Detail Panel (Desktop resizable split / Mobile slide-over drawer; only shown when open) */
              <aside
                style={{ width: `${editorWidth}px` }}
                className="relative shrink-0 border-l border-[var(--line)] bg-[var(--panel)] max-lg:fixed max-lg:bottom-2.5 max-lg:right-2.5 max-lg:top-[68px] max-lg:z-40 max-lg:!w-[min(460px,calc(100vw-24px))] max-lg:overflow-hidden max-lg:rounded-2xl max-lg:border max-lg:border-[var(--line-strong)] max-lg:shadow-2xl"
              >
                {/* Vertical Resizer overlaid on border so header & filter bar meet flush */}
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Redimensionar panel de detalle"
                  title="Arrastra para redimensionar · Doble clic para restablecer"
                  onPointerDown={handleResizerDown}
                  onDoubleClick={() => {
                    setEditorWidth(380);
                    localStorage.setItem("task-vault-editor-width", "380");
                  }}
                  className="group absolute inset-y-0 -left-1.5 z-20 hidden w-3 cursor-col-resize lg:block"
                >
                  <span className="absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 bg-transparent transition-colors group-hover:bg-[var(--primary)]/70" />
                </div>

                <DetailPanel
                  mode={detailMode}
                  task={selectedTask}
                  vault={selectedVault}
                  jiraIssue={selectedJiraIssue}
                  jiraDetail={selectedJiraIssue ? jiraDetails[selectedJiraIssue.key] || null : null}
                  jiraDetailLoading={jiraDetailLoading}
                  onClose={closeDetail}
                  onSaveTask={handleSaveTask}
                  onDeleteTask={handleDeleteTask}
                  onSaveVault={handleSaveVault}
                  onDeleteVault={handleDeleteVault}
                  onMarkVaultUsed={handleMarkVaultUsed}
                  onCreateTaskFromJira={handleCreateTaskFromJira}
                  onRefreshJiraDetail={handleRefreshJiraDetail}
                  onRequestJiraTransition={handleRequestExplicitJiraTransition}
                  onRequestJiraFlag={handleRequestJiraFlag}
                  onAddJiraComment={handleAddJiraComment}
                  jiraPrivateNote={selectedJiraIssue ? jiraNotes[selectedJiraIssue.key] || null : null}
                  jiraIssueReminders={
                    selectedJiraIssue
                      ? reminders.filter((item) => item.jiraIssueKey === selectedJiraIssue.key)
                      : []
                  }
                  onSaveJiraPrivateNote={handleSaveJiraPrivateNote}
                  onCreateJiraReminder={handleCreateJiraReminder}
                  onDeleteJiraReminder={handleDeleteJiraReminder}
                  quickTransitionStatus={quickTransitionStatus}
                  onNotify={notify}
                />
              </aside>
            )}
          </>
        )}
      </div>

      {/* Command Palette (⌘K) */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        tasks={tasks}
        vault={vault}
        jiraIssues={jiraIssues}
        theme={theme}
        onSelectTask={(id) => {
          setView("tasks:operational-all");
          setSelection({ kind: "task", id });
        }}
        onSelectVault={(id) => {
          setView("vault:all");
          setSelection({ kind: "vault", id });
        }}
        onSelectJira={(key) => {
          setView("jira:sprint");
          setSelection({ kind: "jira", id: key });
        }}
        onNewTask={startNewTask}
        onNewVault={startNewVault}
        onOpenMetrics={() => handleViewChange("jira:metrics")}
        onOpenSettings={() => handleViewChange("settings:general")}
        onOpenBackups={openBackupSettings}
        onOpenMyDay={() => handleViewChange("home:my-day")}
        onToggleTheme={toggleTheme}
      />

      <JiraTransitionModal
        request={pendingJiraTransition}
        currentUser={jiraUser || myDay?.user || metrics?.user || null}
        onClose={() => setPendingJiraTransition(null)}
        onConfirm={handleConfirmJiraTransition}
      />

      <JiraFlagModal
        request={pendingJiraFlag}
        currentUser={jiraUser || myDay?.user || metrics?.user || null}
        onClose={() => setPendingJiraFlag(null)}
        onConfirm={handleConfirmJiraFlag}
      />

      {/* Toast Stack */}
      <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col gap-2">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={cn(
              "animate-toast-in pointer-events-auto flex items-center gap-2 rounded-xl border bg-[var(--panel)] px-3.5 py-2.5 text-xs font-semibold text-[var(--text)] shadow-xl",
              toast.variant === "success"
                ? "border-emerald-500/45"
                : toast.variant === "error"
                  ? "border-red-500/50"
                  : "border-[var(--line-strong)]"
            )}
          >
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                toast.variant === "success"
                  ? "bg-emerald-500"
                  : toast.variant === "error"
                    ? "bg-red-500"
                    : "bg-[var(--primary)]"
              )}
            />
            <span>{toast.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
