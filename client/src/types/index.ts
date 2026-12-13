export type TaskPriority = "urgent" | "high" | "medium" | "low";
export type TaskStatus = "todo" | "doing" | "blocked" | "done";
export type VaultType = "link" | "runbook" | "command" | "note";

export interface Task {
  id: string;
  title: string;
  notes: string;
  priority: TaskPriority;
  status: TaskStatus;
  dueDate: string | null;
  project: string;
  tags: string[];
  workType: string;
  jiraIssueKey: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface VaultEntry {
  id: string;
  title: string;
  type: VaultType;
  content: string;
  tags: string[];
  favorite: boolean;
  meta: {
    url?: string;
    username?: string;
  };
  lastUsedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface JiraPrivateNote {
  content: string;
  updatedAt: string;
}

export interface LocalDataResponse {
  version: number;
  tasks: Task[];
  vault: VaultEntry[];
  tags: string[];
  settings?: AppSettings;
  reminders?: Reminder[];
  jiraNotes?: Record<string, JiraPrivateNote>;
}

export type JiraStage = "todo" | "dev" | "blocked" | "qa" | "done";

export interface NotificationSettings {
  /** Notificación nativa del sistema cuando no hay ninguna pestaña de la app abierta. */
  native: boolean;
  quietHours: { enabled: boolean; start: string; end: string; weekends: boolean };
  jira: { enabled: boolean; returned: boolean; comments: boolean; pollMinutes: number };
  tasks: { enabled: boolean; time: string; leadDays: number; overdue: boolean };
}

export interface AppSettings {
  notifications: NotificationSettings;
  general: {
    defaultView: ViewKey;
  };
  myDay: {
    /** días sin moverse en desarrollo o QA para marcar una historia como estancada */
    staleDays: number;
  };
  metrics: {
    closedSprints: number;
    cacheMinutes: number;
  };
  /** Tableros guardados; Sprint, Métricas y Mi día usan el activo. */
  jira: {
    activeBoardId: string;
    boards: JiraBoardSetting[];
  };
  backups: {
    keep: number;
    everyNChanges: number;
  };
}

/** Cambio parcial de configuración: cada sección puede venir incompleta. */
export type AppSettingsUpdate = { [K in keyof AppSettings]?: Partial<AppSettings[K]> };

export interface JiraBoardSetting {
  id: string;
  name: string;
  projectKey: string;
  /** nombre de columna en minúsculas → etapa asignada manualmente (propio de cada tablero) */
  columnStages: Record<string, JiraStage>;
  /** estado destino al deslizar a la derecha (vacío = "Progress Done") */
  quickTransitionStatus?: string;
}

/** Tablero encontrado en Jira al buscar. */
export interface JiraBoardSearchResult {
  id: string;
  name: string;
  /** scrum | kanban | simple */
  type: string;
  projectKey: string;
  projectName: string;
}

export interface JiraConnectionInfo {
  baseUrl: string;
  email: string;
  /** tablero activo */
  boardId: string;
  hasToken: boolean;
  /** hay credenciales: se pueden buscar tableros */
  connected: boolean;
  /** credenciales y tablero activo */
  configured: boolean;
}

export interface JiraConnectionInput {
  baseUrl: string;
  email: string;
  /** vacío = conservar el token guardado */
  apiToken?: string;
}

export interface JiraConnectionTestResult {
  ok: boolean;
  user?: string | null;
  error?: string;
}

export interface BoardColumnInfo {
  name: string;
  stage: JiraStage;
  autoStage: JiraStage;
  statuses: string[];
}

export interface SettingsResponse {
  settings: AppSettings;
  jira: JiraConnectionInfo;
}

export interface JiraUser {
  accountId: string | null;
  displayName: string | null;
  email?: string | null;
  emailAddress?: string | null;
}

export interface JiraSprint {
  id: number;
  name: string;
  state: "active" | "closed" | "future" | string;
  startDate: string | null;
  endDate: string | null;
}

export interface JiraIssue {
  key: string;
  summary: string;
  status: string;
  issueType: string;
  assignee: string;
  assigneeAccountId?: string | null;
  priority: string;
  storyPoints: number | null;
  flagged?: boolean;
  updated: string | null;
  browseUrl: string | null;
  /** Etapa según las columnas del tablero: dev, qa, blocked, todo o done. */
  stage?: string;
}

export interface JiraComment {
  id: string;
  author: string;
  created: string;
  body: unknown;
}

export interface JiraIssueDetail extends JiraIssue {
  labels: string[];
  description: unknown;
  comments: JiraComment[];
}

export interface JiraTransition {
  id: string;
  name: string;
  toStatus: string;
  toStatusId: string | null;
  requiredFields: string[];
}

export interface JiraTransitionResult {
  ok: boolean;
  key: string;
  status: string;
  statusId: string | null;
  stage: string | null;
  updated: string | null;
}

export interface JiraFlagResult {
  ok: boolean;
  key: string;
  flagged: boolean;
  comment: JiraComment | null;
  updated: string | null;
}

export interface JiraReturnEvent {
  fromStatus: string;
  toStatus: string;
  fromStage: string;
  toStage: string;
  at: string;
  by: string;
}

export interface JiraAnalyzedIssue extends JiraIssue {
  stage: "todo" | "dev" | "blocked" | "qa" | "done" | string;
  done: boolean;
  returnCount: number;
  returnEvents: JiraReturnEvent[];
  reachedQaOrDone: boolean;
  devDays: number;
  qaDays: number;
  blockedDays: number;
  cycleTimeDays: number | null;
  agingDays: number;
  carryOver: boolean;
}

export interface JiraAssigneeOption {
  key: string;
  displayName: string;
  accountId: string | null;
}

export interface MetricsBucket {
  name: string;
  count: number;
  points: number;
  done?: boolean;
}

export interface SprintSummaryMetrics {
  totalCount: number;
  completedCount: number;
  remainingCount: number;
  totalPoints: number;
  completedPoints: number;
  remainingPoints: number;
  completionRate: number;
  pointsCompletionRate: number;
  totalBugs: number;
  openBugs: number;
  returnedIssuesCount: number;
  totalReturnEvents: number;
  firstTimeRightRate: number;
  ftrEligible: number;
  carryOverCount: number;
  carryOverPoints: number;
  avgCycleTimeDays: number;
  avgDevDays: number;
  avgQaDays: number;
  avgBlockedDays: number;
  byStatus: MetricsBucket[];
  byType: MetricsBucket[];
}

export interface SprintHistoryEntry {
  sprint: JiraSprint;
  issues: JiraAnalyzedIssue[];
  team: SprintSummaryMetrics;
  me: SprintSummaryMetrics;
}

export interface JiraMetricsPayload {
  generatedAt: string;
  boardColumns: string[];
  user: JiraUser | null;
  assignees: JiraAssigneeOption[];
  active: SprintHistoryEntry | null;
  history: SprintHistoryEntry[];
}

export type ViewKey =
  | "home:my-day"
  | "tasks:operational-today"
  | "tasks:operational-overdue"
  | "tasks:operational-priority"
  | "tasks:operational-all"
  | "tasks:operational-done"
  | "jira:sprint"
  | "jira:metrics"
  | "vault:all"
  | "vault:favorites"
  | "vault:link"
  | "vault:runbook"
  | "vault:command"
  | "vault:note"
  | "settings:general";

export type Selection =
  | { kind: "task"; id: string | null }
  | { kind: "vault"; id: string | null }
  | { kind: "jira"; id: string };

export interface ToastItem {
  id: string;
  message: string;
  variant: "info" | "success" | "error";
}

export type MyDayAttentionKind = "returned" | "blocked" | "stale";

export interface MyDayAttentionItem {
  kind: MyDayAttentionKind;
  days: number;
  detail: string;
  at?: string;
  issue: JiraAnalyzedIssue;
}

export interface MyDaySprint extends JiraSprint {
  daysLeft: number | null;
}

export interface MyDayProgress {
  totalCount: number;
  completedCount: number;
  totalPoints: number;
  completedPoints: number;
  pointsCompletionRate: number;
}

export interface MyDayJira {
  sprint: MyDaySprint | null;
  progress: MyDayProgress | null;
  storiesProgress?: MyDayProgress | null;
  stageCounts: { todo: number; dev: number; blocked: number; qa: number } | null;
  attention: MyDayAttentionItem[];
  openIssues: JiraAnalyzedIssue[];
}

export interface StandupItem {
  kind: "issue" | "task";
  /** Clave de Jira (solo para historias). */
  key: string | null;
  title: string;
  /** Estado de Jira: al que la moviste (Ayer) o el actual (Hoy / Bloqueos). */
  status: string | null;
  /** Etapa del estado (dev, qa, blocked, done…) o estado de la tarea local. */
  stage: string | null;
  url: string | null;
}

export interface StandupSummary {
  since: string;
  sinceLabel: string;
  yesterday: StandupItem[];
  today: StandupItem[];
  blockers: StandupItem[];
  /** Versión en texto plano, lista para pegar en la daily. */
  text: string;
}

export interface MyDayResponse {
  generatedAt: string;
  jiraConfigured: boolean;
  jiraError: string | null;
  user: JiraUser | null;
  jira: MyDayJira | null;
  standup: StandupSummary;
}

// ---------- Notificaciones y recordatorios ----------

export type NotificationType =
  | "jira-returned"
  | "jira-comment"
  | "jira-mention"
  | "task-due"
  | "task-overdue"
  | "reminder"
  | "test";

export type NotificationTarget =
  | { kind: "jira"; key: string; url: string | null }
  | { kind: "task"; id: string }
  | { kind: "reminder"; id: string };

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  target: NotificationTarget | null;
  createdAt: string;
  readAt: string | null;
  /** Llegó en horario de silencio: está en la campanita pero no avisó. */
  silent: boolean;
}

export interface NotificationsResponse {
  items: AppNotification[];
  unread: number;
}

export interface Reminder {
  id: string;
  title: string;
  notes: string;
  /** HH:MM, hora local */
  time: string;
  /** 0 = domingo … 6 = sábado; vacío = una sola vez (usa `date`) */
  days: number[];
  date: string | null;
  enabled: boolean;
  jiraIssueKey?: string | null;
  lastFiredAt: string | null;
  nextAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ReminderInput = Pick<Reminder, "title" | "notes" | "time" | "days" | "date" | "enabled"> & {
  jiraIssueKey?: string | null;
};

export interface AutostartInfo {
  supported: boolean;
  enabled: boolean;
  platform: string;
  path?: string;
}

export interface NotificationStatus {
  nativeSupported: boolean;
  platform: string;
  openTabs: number;
  jira: { configured: boolean; lastCheckedAt: string | null; lastError: string | null };
  autostart: AutostartInfo;
}
