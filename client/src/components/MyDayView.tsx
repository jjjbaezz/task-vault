import { useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Bell,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  Flag,
  History,
  Hourglass,
  ListChecks,
  MessageSquareText,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Star,
  StickyNote,
  Target,
  Zap
} from "lucide-react";
import type {
  JiraAnalyzedIssue,
  JiraPrivateNote,
  MyDayAttentionItem,
  MyDayResponse,
  Reminder,
  StandupItem,
  Task,
  TaskStatus,
  ToastItem,
  VaultEntry
} from "../types";
import {
  cn,
  DEFAULT_QUICK_TRANSITION_STATUS,
  formatSprintDaysTooltip,
  getJiraTypeCategory,
  normalizeStatusLabel,
  sortTasks,
  todayString,
  VAULT_TYPE_LABELS
} from "../lib/utils";
import { InfoPopover } from "./InfoPopover";
import { SwipeTaskCard } from "./SwipeTaskCard";
import { SwipeToTransition } from "./SwipeToTransition";

interface MyDayViewProps {
  myDay: MyDayResponse | null;
  loading: boolean;
  error: string | null;
  tasks: Task[];
  vault: VaultEntry[];
  jiraNotes?: Record<string, JiraPrivateNote>;
  reminders?: Reminder[];
  selectedTaskId: string | null;
  onRefresh: () => void;
  onSelectTask: (task: Task) => void;
  onChangeTaskStatus: (task: Task, status: TaskStatus) => void;
  onDeleteTask: (task: Task) => void;
  onNewTask: () => void;
  onInspectIssue: (issue: JiraAnalyzedIssue) => void;
  onQuickTransitionIssue?: (issue: JiraAnalyzedIssue) => void;
  quickTransitionStatus?: string;
  onOpenVault: (entry: VaultEntry) => void;
  onUseVault: (entry: VaultEntry) => void;
  onShowAllToday: () => void;
  onOpenSettings: () => void;
  onNotify: (message: string, variant?: ToastItem["variant"]) => void;
}

const MAX_TODAY_TASKS = 6;
const MAX_QUICK_ACCESS = 8;

const STAGE_META: Record<string, { label: string; className: string }> = {
  dev: {
    label: "En desarrollo",
    className: "border-[var(--primary-border)] bg-[var(--primary-soft)] text-[var(--primary)]"
  },
  qa: {
    label: "En QA",
    className: "border-indigo-500/35 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300"
  },
  blocked: {
    label: "Bloqueadas",
    className: "border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300"
  },
  todo: {
    label: "Por empezar",
    className: "border-[var(--line)] bg-[var(--panel-soft)] text-[var(--text-secondary)]"
  }
};

const ATTENTION_META: Record<
  MyDayAttentionItem["kind"] | "overdue",
  { icon: ReactNode; label: string; tone: string }
> = {
  returned: {
    icon: <RotateCcw className="h-4 w-4" />,
    label: "Devuelta",
    tone: "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400"
  },
  blocked: {
    icon: <Ban className="h-4 w-4" />,
    label: "Bloqueada",
    tone: "border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300"
  },
  stale: {
    icon: <Hourglass className="h-4 w-4" />,
    label: "Estancada",
    tone: "border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300"
  },
  overdue: {
    icon: <CalendarClock className="h-4 w-4" />,
    label: "Atrasada",
    tone: "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400"
  }
};

/** Misma regla que el standup del servidor: lo atrasado, lo de hoy, lo urgente sin fecha y lo que está en curso. */
export function isTaskForToday(task: Task, today: string): boolean {
  if (task.status === "done") return false;
  if (task.status === "doing") return true;
  if (task.dueDate) return task.dueDate <= today;
  return task.priority === "urgent";
}

function greeting(date: Date): string {
  const hour = date.getHours();
  if (hour < 12) return "Buenos días";
  if (hour < 19) return "Buenas tardes";
  return "Buenas noches";
}

function capitalize(value: string): string {
  return value ? value[0].toUpperCase() + value.slice(1) : value;
}

function daysLabel(days: number): string {
  if (days < 1) return "hoy";
  const rounded = Math.round(days);
  return rounded === 1 ? "1 día" : `${rounded} días`;
}

function Panel({
  icon,
  title,
  count,
  info,
  action,
  children,
  className
}: {
  icon: ReactNode;
  title: string;
  count?: number | string;
  info?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "flex min-w-0 flex-col rounded-2xl border border-[var(--line)] bg-[var(--panel)] shadow-sm",
        className
      )}
    >
      <header className="flex min-h-[3.25rem] items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-[var(--primary)]">{icon}</span>
          <h2 className="truncate text-[13.5px] font-bold tracking-tight text-[var(--text)]">{title}</h2>
          {count !== undefined && (
            <span className="rounded-full border border-[var(--line)] bg-[var(--panel-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)]">
              {count}
            </span>
          )}
          {info}
        </div>
        {action}
      </header>
      <div className="flex min-h-0 flex-1 flex-col p-3.5">{children}</div>
    </section>
  );
}

function EmptyNote({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-1 py-6 text-center">
      <div className="mb-1 flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--panel-soft)]">
        {icon}
      </div>
      <div className="text-[13px] font-bold text-[var(--text)]">{title}</div>
      {children && <div className="max-w-xs text-xs text-[var(--muted)]">{children}</div>}
    </div>
  );
}

function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="grid grid-cols-1 gap-2">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-12 animate-pulse rounded-xl bg-[var(--panel-soft)]" />
      ))}
    </div>
  );
}

const linkButton =
  "inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[var(--primary)] transition hover:bg-[var(--primary-soft)]";

const DONE_TONE = "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";

type StandupSectionKey = "yesterday" | "today" | "blockers";

const STANDUP_SECTION_META: Record<StandupSectionKey, { icon: ReactNode; accent: string; empty: string }> = {
  yesterday: {
    icon: <History className="h-3.5 w-3.5" />,
    accent: "text-emerald-600 dark:text-emerald-400",
    empty: "Sin movimientos desde el día hábil anterior"
  },
  today: {
    icon: <Target className="h-3.5 w-3.5" />,
    accent: "text-[var(--primary)]",
    empty: "Nada en curso todavía"
  },
  blockers: {
    icon: <Ban className="h-3.5 w-3.5" />,
    accent: "text-amber-600 dark:text-amber-400",
    empty: "Ninguno"
  }
};

/** Etiqueta de la derecha de cada ítem: qué pasó (Ayer) o en qué estado está (Hoy / Bloqueos). */
function standupBadge(item: StandupItem, section: StandupSectionKey): { label: string; tone: string } | null {
  if (item.stage === "done" && section === "yesterday") {
    return { label: "Completada", tone: DONE_TONE };
  }
  if (item.kind === "task") {
    return section === "blockers" ? { label: "Bloqueada", tone: STAGE_META.blocked.className } : null;
  }
  if (!item.status) return null;
  return {
    label: section === "yesterday" ? `→ ${item.status}` : item.status,
    tone: (item.stage && STAGE_META[item.stage]?.className) || STAGE_META.todo.className
  };
}

function StandupSection({
  section,
  title,
  items,
  onOpenItem
}: {
  section: StandupSectionKey;
  title: string;
  items: StandupItem[];
  onOpenItem: (item: StandupItem) => void;
}) {
  const meta = STANDUP_SECTION_META[section];
  const calm = section === "blockers" && items.length === 0;
  return (
    <section aria-label={title}>
      <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
        <span className={calm ? "text-emerald-600 dark:text-emerald-400" : meta.accent}>
          {calm ? <CheckCircle2 className="h-3.5 w-3.5" /> : meta.icon}
        </span>
        {title}
        {items.length > 0 && (
          <span className="rounded-full bg-[var(--panel-soft)] px-1.5 text-[10px] font-semibold normal-case tracking-normal">
            {items.length}
          </span>
        )}
      </h3>
      {items.length === 0 ? (
        <p className="mt-1.5 pl-5 text-xs text-[var(--muted)]">{meta.empty}</p>
      ) : (
        <ul className="mt-1.5 grid grid-cols-1 divide-y divide-[var(--line)] overflow-hidden rounded-xl border border-[var(--line)]">
          {items.map((item, index) => {
            const badge = standupBadge(item, section);
            const clickable = item.kind === "issue";
            const content = (
              <>
                {item.kind === "issue" ? (
                  <span className="w-[74px] shrink-0 font-mono text-[11px] font-bold text-[var(--primary)]">
                    {item.key}
                  </span>
                ) : (
                  <span className="inline-flex w-[74px] shrink-0 items-center gap-1 text-[11px] font-semibold text-[var(--muted)]">
                    <ListChecks className="h-3 w-3" />
                    Tarea
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--text)]">{item.title}</span>
                {badge ? (
                  <span
                    title={badge.label}
                    className={cn(
                      "w-[9.5rem] shrink-0 truncate rounded-md border px-1.5 py-0.5 text-center text-[10px] font-bold uppercase tracking-wide max-sm:hidden",
                      badge.tone
                    )}
                  >
                    {badge.label}
                  </span>
                ) : (
                  <span aria-hidden="true" className="w-[9.5rem] shrink-0 max-sm:hidden" />
                )}
              </>
            );
            const rowClass = "flex w-full items-center gap-2.5 px-3 py-2 text-left";
            return (
              <li key={`${index}-${item.key || item.title}`} className="min-w-0">
                {clickable ? (
                  <button
                    type="button"
                    title={`${item.key} · ${item.title}`}
                    onClick={() => onOpenItem(item)}
                    className={cn(rowClass, "transition hover:bg-[var(--card-hover)]")}
                  >
                    {content}
                  </button>
                ) : (
                  <div title={item.title} className={rowClass}>
                    {content}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function MyDayView({
  myDay,
  loading,
  error,
  tasks,
  vault,
  jiraNotes = {},
  reminders = [],
  selectedTaskId,
  onRefresh,
  onSelectTask,
  onChangeTaskStatus,
  onDeleteTask,
  onNewTask,
  onInspectIssue,
  onQuickTransitionIssue,
  quickTransitionStatus = DEFAULT_QUICK_TRANSITION_STATUS,
  onOpenVault,
  onUseVault,
  onShowAllToday,
  onOpenSettings,
  onNotify
}: MyDayViewProps) {
  const now = new Date();
  const today = todayString();
  const jira = myDay?.jira || null;
  const firstLoad = loading && !myDay;

  const [sprintFilter, setSprintFilter] = useState<"all" | "stories">(() => {
    try {
      return localStorage.getItem("task-vault-myday-sprint-filter") === "stories" ? "stories" : "all";
    } catch {
      return "all";
    }
  });

  const handleSprintFilterChange = (next: "all" | "stories") => {
    setSprintFilter(next);
    try {
      localStorage.setItem("task-vault-myday-sprint-filter", next);
    } catch {
      // ignore storage errors
    }
  };

  const storiesOnly = sprintFilter === "stories";
  const sprintOpenIssues = useMemo(() => {
    if (!jira) return [];
    if (!storiesOnly) return jira.openIssues;
    return jira.openIssues.filter((issue) => getJiraTypeCategory(issue.issueType) === "story");
  }, [jira, storiesOnly]);

  const sprintStageCounts = useMemo(() => {
    if (!jira?.stageCounts) return null;
    if (!storiesOnly) return jira.stageCounts;
    const counts = { todo: 0, dev: 0, blocked: 0, qa: 0 };
    for (const issue of sprintOpenIssues) {
      if (issue.stage === "todo" || issue.stage === "dev" || issue.stage === "blocked" || issue.stage === "qa") {
        counts[issue.stage] += 1;
      }
    }
    return counts;
  }, [jira?.stageCounts, sprintOpenIssues, storiesOnly]);

  const sprintProgress = jira
    ? storiesOnly
      ? (jira.storiesProgress ?? jira.progress)
      : jira.progress
    : null;

  const todayTasks = useMemo(
    () => sortTasks(tasks.filter((task) => isTaskForToday(task, today))),
    [tasks, today]
  );
  const overdueTasks = useMemo(
    () => todayTasks.filter((task) => task.dueDate && task.dueDate < today),
    [todayTasks, today]
  );

  // Favoritas primero; después, lo más reciente (usado, editado o creado),
  // para que una entrada recién añadida aparezca sin tener que marcarla.
  const quickAccess = useMemo(() => {
    const lastActivity = (entry: VaultEntry) => entry.lastUsedAt || entry.updatedAt || entry.createdAt || "";
    return [...vault]
      .sort((a, b) => {
        if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
        return lastActivity(b).localeCompare(lastActivity(a));
      })
      .slice(0, MAX_QUICK_ACCESS);
  }, [vault]);

  const attentionCount = (jira?.attention.length || 0) + overdueTasks.length;
  const firstName = myDay?.user?.displayName?.split(/\s+/)[0];
  const dateLabel = capitalize(
    now.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" })
  );

  const copyStandup = async () => {
    if (!myDay) return;
    try {
      await navigator.clipboard.writeText(myDay.standup.text);
      onNotify("Standup copiado al portapapeles", "success");
    } catch {
      onNotify("No se pudo copiar el standup", "error");
    }
  };

  /** Si la historia sigue abierta se ve en el panel lateral; si ya se cerró, se abre en Jira. */
  const openStandupItem = (item: StandupItem) => {
    const openIssue = jira?.openIssues.find((issue) => issue.key === item.key);
    if (openIssue) {
      onInspectIssue(openIssue);
    } else if (item.url) {
      window.open(item.url, "_blank", "noopener,noreferrer");
    }
  };

  const jiraUnavailable = myDay && !myDay.jiraConfigured;

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-[var(--list-bg)]">
      {/* Header */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--chrome)] px-5 py-3">
        <div className="min-w-0">
          <h1 className="text-[15px] font-bold tracking-tight text-[var(--text)]">
            {greeting(now)}
            {firstName ? `, ${firstName}` : ""}
          </h1>
          <p className="mt-0.5 text-xs text-[var(--muted)]">{dateLabel}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {jira?.sprint && (
            <span
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400"
              title={jira.sprint.daysLeft !== null ? formatSprintDaysTooltip(jira.sprint.endDate) : undefined}
            >
              <Zap className="h-3.5 w-3.5" />
              {jira.sprint.name}
              {jira.sprint.daysLeft !== null && ` · ${jira.sprint.daysLeft}d hábiles`}
            </span>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--panel-soft)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--line-strong)] hover:text-[var(--text)] disabled:opacity-60"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            <span className="hidden sm:inline">Actualizar</span>
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid max-w-6xl gap-4 px-5 py-5">
          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-500">
              No se pudo cargar Mi día: {error}
            </div>
          )}
          {myDay?.jiraConfigured && myDay.jiraError && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-700 dark:text-amber-300">
              No se pudo consultar Jira; se muestran solo tus tareas locales. {myDay.jiraError}
            </div>
          )}

          {/* Attention */}
          <Panel
            icon={<AlertTriangle className="h-4 w-4" />}
            title="Necesita tu atención"
            count={firstLoad ? "…" : attentionCount}
          >
            {firstLoad ? (
              <Skeleton rows={2} />
            ) : attentionCount === 0 ? (
              <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-[13px] font-medium text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                Todo en orden: nada devuelto, bloqueado, estancado ni atrasado.
              </div>
            ) : (
              <ul className="grid grid-cols-1 gap-2">
                {jira?.attention.map((item) => {
                  const meta = ATTENTION_META[item.kind];
                  return (
                    <li key={`${item.kind}-${item.issue.key}`}>
                      <button
                        type="button"
                        onClick={() => onInspectIssue(item.issue)}
                        className="flex w-full items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--card-bg)] px-3.5 py-2.5 text-left transition hover:border-[var(--line-strong)] hover:bg-[var(--card-hover)]"
                      >
                        <span
                          className={cn(
                            "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                            meta.tone
                          )}
                        >
                          {meta.icon}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="font-mono text-[11px] font-bold text-[var(--primary)]">
                              {item.issue.key}
                            </span>
                            <span className="truncate text-[13px] font-semibold text-[var(--text)]">
                              {item.issue.summary}
                            </span>
                          </span>
                          <span className="mt-0.5 block truncate text-xs text-[var(--muted)]">
                            {item.detail}
                            {item.kind !== "returned" && ` · ${daysLabel(item.days)}`}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider max-sm:hidden",
                            meta.tone
                          )}
                        >
                          {meta.label}
                        </span>
                      </button>
                    </li>
                  );
                })}
                {overdueTasks.map((task) => (
                  <li key={`overdue-${task.id}`}>
                    <button
                      type="button"
                      onClick={() => onSelectTask(task)}
                      className="flex w-full items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--card-bg)] px-3.5 py-2.5 text-left transition hover:border-[var(--line-strong)] hover:bg-[var(--card-hover)]"
                    >
                      <span
                        className={cn(
                          "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                          ATTENTION_META.overdue.tone
                        )}
                      >
                        {ATTENTION_META.overdue.icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-[var(--text)]">
                          {task.title}
                        </span>
                        <span className="mt-0.5 block text-xs text-[var(--muted)]">
                          Tarea con fecha {task.dueDate}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider max-sm:hidden",
                          ATTENTION_META.overdue.tone
                        )}
                      >
                        {ATTENTION_META.overdue.label}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {jiraUnavailable && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-[var(--line-strong)] px-3.5 py-2.5 text-xs text-[var(--muted)]">
                <span>Conecta Jira y elige tu tablero para ver aquí las historias devueltas, bloqueadas o estancadas.</span>
                <button type="button" onClick={onOpenSettings} className={linkButton}>
                  <Settings className="h-3.5 w-3.5" />
                  Configurar
                </button>
              </div>
            )}
          </Panel>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
            {/* Today */}
            <Panel
              icon={<ListChecks className="h-4 w-4" />}
              title="Hoy"
              count={todayTasks.length}
              info={
                <InfoPopover label="Ayuda sobre Hoy" title="Gestos rápidos">
                  <p>Arrastra una tarea a la derecha para completarla o a la izquierda para eliminarla.</p>
                </InfoPopover>
              }
              action={
                <button type="button" onClick={onNewTask} className={linkButton} title="Nueva tarea (N)">
                  <Plus className="h-3.5 w-3.5" />
                  Tarea
                </button>
              }
            >
              {todayTasks.length === 0 ? (
                <EmptyNote
                  icon={<CheckCircle2 className="h-4 w-4 text-emerald-500" />}
                  title="Nada pendiente para hoy"
                >
                  Aquí aparecen tus tareas atrasadas, las de hoy, las urgentes sin fecha y las que tienes en curso.
                </EmptyNote>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {/* Altura máxima con scroll interno alineada con Mi sprint */}
                  <div
                    aria-label="Tus tareas para hoy"
                    className="-mr-1.5 grid max-h-[26.5rem] grid-cols-1 gap-2 overflow-y-auto pr-1.5 [scrollbar-gutter:stable]"
                  >
                    {todayTasks.map((task) => (
                      <SwipeTaskCard
                        key={task.id}
                        task={task}
                        active={selectedTaskId === task.id}
                        onSelect={() => onSelectTask(task)}
                        onChangeStatus={onChangeTaskStatus}
                        onDelete={onDeleteTask}
                      />
                    ))}
                  </div>
                  {todayTasks.length > MAX_TODAY_TASKS && (
                    <button type="button" onClick={onShowAllToday} className={cn(linkButton, "self-start")}>
                      Ver todas en Mis tareas ({todayTasks.length})
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}
            </Panel>

            {/* Sprint */}
            <Panel
              icon={<Target className="h-4 w-4" />}
              title="Mi sprint"
              count={jira?.sprint ? sprintOpenIssues.length : undefined}
              info={
                onQuickTransitionIssue ? (
                  <InfoPopover label="Ayuda sobre Mi sprint" title="Cambio rápido de estado">
                    <p>
                      Arrastra una fila a la derecha para moverla a{" "}
                      <strong className="font-semibold text-[var(--text)]">{quickTransitionStatus}</strong> (pide
                      confirmación).
                    </p>
                  </InfoPopover>
                ) : undefined
              }
              action={
                jira?.sprint ? (
                  <div
                    role="group"
                    aria-label="Filtrar ítems del sprint"
                    className="inline-flex rounded-lg border border-[var(--line)] bg-[var(--panel-soft)] p-0.5 text-[11px]"
                  >
                    <button
                      type="button"
                      aria-pressed={!storiesOnly}
                      onClick={() => handleSprintFilterChange("all")}
                      className={cn(
                        "rounded-md px-2 py-0.5 font-semibold transition",
                        !storiesOnly
                          ? "bg-[var(--primary)] text-white"
                          : "text-[var(--muted)] hover:text-[var(--text)]"
                      )}
                    >
                      Todo
                    </button>
                    <button
                      type="button"
                      aria-pressed={storiesOnly}
                      onClick={() => handleSprintFilterChange("stories")}
                      className={cn(
                        "rounded-md px-2 py-0.5 font-semibold transition",
                        storiesOnly
                          ? "bg-[var(--primary)] text-white"
                          : "text-[var(--muted)] hover:text-[var(--text)]"
                      )}
                    >
                      Solo historias
                    </button>
                  </div>
                ) : undefined
              }
            >
              {firstLoad ? (
                <Skeleton rows={3} />
              ) : !myDay?.jiraConfigured ? (
                <EmptyNote icon={<Zap className="h-4 w-4 text-amber-500" />} title="Jira sin conectar o sin tablero">
                  <button type="button" onClick={onOpenSettings} className={linkButton}>
                    Ir a Configuración
                  </button>
                </EmptyNote>
              ) : !jira ? (
                <EmptyNote icon={<Zap className="h-4 w-4 text-amber-500" />} title="Sin datos de Jira">
                  Pulsa Actualizar para intentarlo de nuevo.
                </EmptyNote>
              ) : !jira.sprint || !sprintProgress || !sprintStageCounts ? (
                <EmptyNote icon={<Zap className="h-4 w-4 text-amber-500" />} title="No hay sprint activo" />
              ) : (
                <div className="grid grid-cols-1 gap-3.5">
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[13px] font-semibold text-[var(--text)]">
                        {sprintProgress.completedPoints} de {sprintProgress.totalPoints} SP completados
                      </span>
                      <span className="text-[13px] font-bold text-[var(--primary)]">
                        {sprintProgress.pointsCompletionRate}%
                      </span>
                    </div>
                    <div
                      className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--panel-soft)]"
                      role="progressbar"
                      aria-valuenow={sprintProgress.pointsCompletionRate}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label="Avance de tus Story Points en el sprint"
                    >
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[var(--primary)] to-indigo-500 transition-all"
                        style={{ width: `${Math.min(100, sprintProgress.pointsCompletionRate)}%` }}
                      />
                    </div>
                    <div className="mt-1.5 text-xs text-[var(--muted)]">
                      {sprintProgress.completedCount} de {sprintProgress.totalCount}{" "}
                      {storiesOnly ? "historias terminadas" : "ítems terminados"}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(["dev", "qa", "blocked", "todo"] as const).map((stage) => (
                      <span
                        key={stage}
                        className={cn(
                          "rounded-md border px-2 py-0.5 text-[11px] font-semibold",
                          STAGE_META[stage].className
                        )}
                      >
                        {STAGE_META[stage].label} · {sprintStageCounts[stage]}
                      </span>
                    ))}
                  </div>

                  {sprintOpenIssues.length === 0 ? (
                    storiesOnly && sprintProgress.totalCount === 0 ? (
                      <EmptyNote
                        icon={<CheckCircle2 className="h-4 w-4 text-emerald-500" />}
                        title="No tienes historias en este sprint"
                      >
                        {jira.openIssues.length > 0 && (
                          <button
                            type="button"
                            onClick={() => handleSprintFilterChange("all")}
                            className={linkButton}
                          >
                            Ver todos los ítems ({jira.openIssues.length})
                          </button>
                        )}
                      </EmptyNote>
                    ) : (
                      <EmptyNote
                        icon={<CheckCircle2 className="h-4 w-4 text-emerald-500" />}
                        title={
                          storiesOnly
                            ? "Todas tus historias están terminadas"
                            : "Todos tus ítems del sprint están terminados"
                        }
                      />
                    )
                  ) : (
                    // Altura máxima con scroll interno: con muchas historias el panel no empuja el resto de la vista.
                    <ul
                      aria-label={storiesOnly ? "Tus historias abiertas del sprint" : "Tus ítems abiertos del sprint"}
                      className="-mr-1.5 grid max-h-[22rem] grid-cols-1 gap-1 overflow-y-auto pr-1.5 [scrollbar-gutter:stable]"
                    >
                      {sprintOpenIssues.map((issue) => {
                        const alreadyTarget =
                          normalizeStatusLabel(issue.status) ===
                          normalizeStatusLabel(quickTransitionStatus);
                        const privateNote = jiraNotes[issue.key]?.content?.trim() || "";
                        const hasReminder = reminders.some(
                          (item) => item.enabled && item.jiraIssueKey === issue.key
                        );
                        return (
                          <li key={issue.key}>
                            <SwipeToTransition
                              compact
                              targetLabel={quickTransitionStatus}
                              disabled={!onQuickTransitionIssue || alreadyTarget}
                              onTrigger={() => onQuickTransitionIssue?.(issue)}
                            >
                              <button
                                type="button"
                                title={
                                  alreadyTarget
                                    ? `${issue.key} · ${issue.summary}`
                                    : `${issue.key} · ${issue.summary} (arrastra a la derecha para pasar a ${quickTransitionStatus})`
                                }
                                onClick={() => onInspectIssue(issue)}
                                className="flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2.5 py-2 text-left transition hover:border-[var(--line)] hover:bg-[var(--card-hover)]"
                              >
                                <span className="w-[74px] shrink-0 font-mono text-[11px] font-bold text-[var(--primary)]">
                                  {issue.key}
                                </span>
                                {issue.flagged && (
                                  <Flag
                                    aria-label="Con impedimento"
                                    className="h-3.5 w-3.5 shrink-0 fill-red-500 text-red-500"
                                  />
                                )}
                                <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--text)]">
                                  {issue.summary}
                                </span>
                                {privateNote && (
                                  <span
                                    title={`Nota privada: ${privateNote.slice(0, 140)}`}
                                    className="shrink-0 text-indigo-500"
                                  >
                                    <StickyNote className="h-3.5 w-3.5" />
                                  </span>
                                )}
                                {hasReminder && (
                                  <span
                                    title="Tiene un seguimiento programado"
                                    className="shrink-0 text-amber-500"
                                  >
                                    <Bell className="h-3.5 w-3.5" />
                                  </span>
                                )}
                                <span
                                  title={issue.status}
                                  className={cn(
                                    "w-[9.5rem] shrink-0 truncate rounded-md border px-1.5 py-0.5 text-center text-[10px] font-bold uppercase tracking-wide max-sm:hidden",
                                    (STAGE_META[issue.stage] || STAGE_META.todo).className
                                  )}
                                >
                                  {issue.status}
                                </span>
                                <span className="w-10 shrink-0 text-right text-[11px] font-semibold text-[var(--muted)]">
                                  {issue.storyPoints ?? "—"} SP
                                </span>
                              </button>
                            </SwipeToTransition>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </Panel>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
            {/* Quick access */}
            <Panel icon={<Star className="h-4 w-4" />} title="Accesos rápidos" count={quickAccess.length}>
              {quickAccess.length === 0 ? (
                <EmptyNote icon={<BookOpen className="h-4 w-4 text-emerald-500" />} title="Sin accesos todavía">
                  Añade recursos y aparecerán aquí; las favoritas van primero.
                </EmptyNote>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {quickAccess.map((entry) => {
                    const url = entry.meta?.url;
                    const body = (
                      <>
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                          {url ? <ExternalLink className="h-3.5 w-3.5" /> : <BookOpen className="h-3.5 w-3.5" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-semibold text-[var(--text)]">
                            {entry.title}
                          </span>
                          <span className="block truncate text-[11px] text-[var(--muted)]">
                            {VAULT_TYPE_LABELS[entry.type] || entry.type}
                            {url ? ` · ${url.replace(/^https?:\/\//, "")}` : ""}
                          </span>
                        </span>
                        {entry.favorite && <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />}
                      </>
                    );
                    const className =
                      "flex min-w-0 items-center gap-2.5 rounded-xl border border-[var(--line)] bg-[var(--card-bg)] px-3 py-2 text-left transition hover:border-[var(--line-strong)] hover:bg-[var(--card-hover)]";
                    return url ? (
                      <a
                        key={entry.id}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => onUseVault(entry)}
                        title={`Abrir ${url}`}
                        className={className}
                      >
                        {body}
                      </a>
                    ) : (
                      <button key={entry.id} type="button" onClick={() => onOpenVault(entry)} className={className}>
                        {body}
                      </button>
                    );
                  })}
                </div>
              )}
            </Panel>

            {/* Standup */}
            <Panel
              icon={<MessageSquareText className="h-4 w-4" />}
              title="Standup"
              info={
                <InfoPopover label="¿Qué incluye el Standup?" title="Standup">
                  <p>
                    Tus movimientos en Jira y tareas cerradas desde el día hábil anterior. &ldquo;Copiar&rdquo; lo deja
                    en texto listo para pegar en la daily.
                  </p>
                </InfoPopover>
              }
              action={
                <button
                  type="button"
                  onClick={copyStandup}
                  disabled={!myDay}
                  className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-gradient-to-b from-[var(--primary)] to-[var(--primary-strong)] px-2.5 text-xs font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-50"
                >
                  <ClipboardCopy className="h-3.5 w-3.5" />
                  Copiar
                </button>
              }
            >
              {!myDay ? (
                <Skeleton rows={3} />
              ) : (
                <div className="grid grid-cols-1 gap-4">
                  <StandupSection
                    section="yesterday"
                    title={myDay.standup.sinceLabel}
                    items={myDay.standup.yesterday}
                    onOpenItem={openStandupItem}
                  />
                  <StandupSection
                    section="today"
                    title="Hoy"
                    items={myDay.standup.today}
                    onOpenItem={openStandupItem}
                  />
                  <StandupSection
                    section="blockers"
                    title="Bloqueos"
                    items={myDay.standup.blockers}
                    onOpenItem={openStandupItem}
                  />
                </div>
              )}
            </Panel>
          </div>
        </div>
      </div>
    </div>
  );
}
