import { useEffect, useState } from "react";
import {
  ArrowRight,
  Copy,
  ExternalLink,
  Flag,
  FlagOff,
  Loader2,
  PanelRight,
  Plus,
  RefreshCw,
  Save,
  Send,
  Star,
  Trash2,
  X
} from "lucide-react";
import type {
  JiraIssue,
  JiraIssueDetail,
  JiraPrivateNote,
  JiraTransition,
  Reminder,
  ReminderInput,
  Task,
  TaskPriority,
  TaskStatus,
  VaultEntry,
  VaultType
} from "../types";
import { api } from "../lib/api";
import {
  adfToHtml,
  cn,
  extractPlaceholders,
  findMatchingTransition,
  getJiraPrioritySignal,
  getStoryPointsValue,
  normalizeStatusLabel,
  parseTags,
  PRIORITY_LABELS,
  STATUS_LABELS,
  VAULT_TYPE_LABELS
} from "../lib/utils";
import { CopyActions } from "./CopyActions";
import { DatePicker } from "./DatePicker";
import { JiraPrivateNotes } from "./JiraPrivateNotes";

interface DetailPanelProps {
  mode: "empty" | "task" | "vault" | "jira";
  task: Partial<Task> | null;
  vault: Partial<VaultEntry> | null;
  jiraIssue: JiraIssue | null;
  jiraDetail: JiraIssueDetail | null;
  jiraDetailLoading: boolean;
  onClose: () => void;
  onSaveTask: (id: string | null, payload: Partial<Task>) => Promise<void>;
  onDeleteTask: (task: Task) => Promise<void>;
  onSaveVault: (id: string | null, payload: Partial<VaultEntry>) => Promise<void>;
  onDeleteVault: (entry: VaultEntry) => Promise<void>;
  onMarkVaultUsed: (entry: VaultEntry) => Promise<void>;
  onCreateTaskFromJira: (issue: JiraIssue) => Promise<void>;
  onRefreshJiraDetail: (key: string) => Promise<void>;
  onRequestJiraTransition?: (issue: JiraIssue, transition: JiraTransition) => void;
  onRequestJiraFlag?: (issue: JiraIssue, flagged: boolean) => void;
  onAddJiraComment?: (key: string, body: string) => Promise<void>;
  jiraPrivateNote?: JiraPrivateNote | null;
  jiraIssueReminders?: Reminder[];
  onSaveJiraPrivateNote?: (key: string, content: string) => Promise<void>;
  onCreateJiraReminder?: (payload: ReminderInput) => Promise<void>;
  onDeleteJiraReminder?: (id: string) => Promise<void>;
  quickTransitionStatus?: string;
  onNotify: (message: string, variant?: "info" | "success" | "error") => void;
}

export function DetailPanel({
  mode,
  task,
  vault,
  jiraIssue,
  jiraDetail,
  jiraDetailLoading,
  onClose,
  onSaveTask,
  onDeleteTask,
  onSaveVault,
  onDeleteVault,
  onMarkVaultUsed,
  onCreateTaskFromJira,
  onRefreshJiraDetail,
  onRequestJiraTransition,
  onRequestJiraFlag,
  onAddJiraComment,
  jiraPrivateNote = null,
  jiraIssueReminders = [],
  onSaveJiraPrivateNote,
  onCreateJiraReminder,
  onDeleteJiraReminder,
  quickTransitionStatus,
  onNotify
}: DetailPanelProps) {
  // Task local form state
  const [taskTitle, setTaskTitle] = useState("");
  const [taskPriority, setTaskPriority] = useState<TaskPriority>("medium");
  const [taskStatus, setTaskStatus] = useState<TaskStatus>("todo");
  const [taskDueDate, setTaskDueDate] = useState<string | null>(null);
  const [taskProject, setTaskProject] = useState("");
  const [taskJiraKey, setTaskJiraKey] = useState("");
  const [taskTags, setTaskTags] = useState("");
  const [taskNotes, setTaskNotes] = useState("");

  // Vault local form state
  const [vaultTitle, setVaultTitle] = useState("");
  const [vaultType, setVaultType] = useState<VaultType>("note");
  const [vaultUrl, setVaultUrl] = useState("");
  const [vaultUser, setVaultUser] = useState("");
  const [vaultTags, setVaultTags] = useState("");
  const [vaultContent, setVaultContent] = useState("");
  const [vaultFavorite, setVaultFavorite] = useState(false);

  // Command placeholder modal state
  const [placeholderModal, setPlaceholderModal] = useState<{
    keys: string[];
    values: Record<string, string>;
    template: string;
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [jiraTransitions, setJiraTransitions] = useState<JiraTransition[]>([]);
  const [jiraTransitionsLoading, setJiraTransitionsLoading] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [commentSending, setCommentSending] = useState(false);
  const [showAllComments, setShowAllComments] = useState(false);

  const currentJiraStatus = jiraDetail?.status || jiraIssue?.status || "";
  const isJiraFlagged = Boolean(jiraDetail?.flagged ?? jiraIssue?.flagged);

  useEffect(() => {
    setCommentText("");
    setShowAllComments(false);
  }, [jiraIssue?.key]);

  const handleSubmitComment = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!jiraIssue || !onAddJiraComment || commentSending) return;
    const text = commentText.trim();
    if (!text) return;
    setCommentSending(true);
    try {
      await onAddJiraComment(jiraIssue.key, text);
      setCommentText("");
    } catch {
      // El handler del padre muestra la notificación de error
    } finally {
      setCommentSending(false);
    }
  };

  useEffect(() => {
    if (mode !== "jira" || !jiraIssue?.key) {
      setJiraTransitions([]);
      setJiraTransitionsLoading(false);
      return;
    }
    let cancelled = false;
    setJiraTransitionsLoading(true);
    api
      .getJiraIssueTransitions(jiraIssue.key)
      .then((res) => {
        if (!cancelled) setJiraTransitions(res.transitions || []);
      })
      .catch(() => {
        if (!cancelled) setJiraTransitions([]);
      })
      .finally(() => {
        if (!cancelled) setJiraTransitionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, jiraIssue?.key, currentJiraStatus]);

  useEffect(() => {
    if (mode === "task" && task) {
      setTaskTitle(task.title || "");
      setTaskPriority(task.priority || "medium");
      setTaskStatus(task.status || "todo");
      setTaskDueDate(task.dueDate || null);
      setTaskProject(task.project || "");
      setTaskJiraKey(task.jiraIssueKey || "");
      setTaskTags((task.tags || []).join(", "));
      setTaskNotes(task.notes || "");
    }
  }, [mode, task?.id, task?.updatedAt, task?.status, task?.title]);

  useEffect(() => {
    if (mode === "vault" && vault) {
      setVaultTitle(vault.title || "");
      setVaultType(vault.type || "note");
      setVaultUrl(vault.meta?.url || "");
      setVaultUser(vault.meta?.username || "");
      setVaultTags((vault.tags || []).join(", "));
      setVaultContent(vault.content || "");
      setVaultFavorite(Boolean(vault.favorite));
    }
  }, [mode, vault?.id, vault?.updatedAt, vault?.title, vault?.type, vault?.id ? null : vault]);

  const headerTitle =
    mode === "task"
      ? task?.id
        ? "Editar tarea"
        : "Nueva tarea"
      : mode === "vault"
        ? vault?.id
          ? "Editar recurso"
          : "Nuevo recurso"
        : mode === "jira" && jiraIssue
          ? `Historia · ${jiraIssue.key}`
          : "Detalle";

  const handleTaskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    setSaving(true);
    try {
      await onSaveTask(task?.id || null, {
        title: taskTitle.trim(),
        priority: taskPriority,
        status: taskStatus,
        dueDate: taskDueDate,
        project: taskProject.trim(),
        jiraIssueKey: taskJiraKey.trim() || null,
        tags: parseTags(taskTags),
        notes: taskNotes,
        workType: "operativa"
      });
    } finally {
      setSaving(false);
    }
  };

  const handleVaultSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vaultTitle.trim()) return;
    setSaving(true);
    try {
      await onSaveVault(vault?.id || null, {
        title: vaultTitle.trim(),
        type: vaultType,
        tags: parseTags(vaultTags),
        favorite: vaultFavorite,
        content: vaultContent,
        meta: {
          url: vaultUrl.trim(),
          username: vaultUser.trim()
        }
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCopyVault = async () => {
    const content = vaultContent || vaultUrl || "";
    if (vaultType === "command") {
      const keys = extractPlaceholders(content);
      if (keys.length > 0) {
        setPlaceholderModal({
          keys,
          values: Object.fromEntries(keys.map((k) => [k, ""])),
          template: content
        });
        return;
      }
    }
    await navigator.clipboard.writeText(content);
    onNotify("Copiado al portapapeles", "success");
    if (vault?.id) {
      await onMarkVaultUsed(vault as VaultEntry);
    }
  };

  const confirmPlaceholderCopy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!placeholderModal) return;
    let output = placeholderModal.template;
    for (const key of placeholderModal.keys) {
      output = output.replaceAll(`{{${key}}}`, placeholderModal.values[key] ?? "");
    }
    await navigator.clipboard.writeText(output);
    setPlaceholderModal(null);
    onNotify("Comando copiado al portapapeles", "success");
    if (vault?.id) {
      await onMarkVaultUsed(vault as VaultEntry);
    }
  };

  const inputClass =
    "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-soft)] px-3 py-2 text-[13px] text-[var(--text)] placeholder:text-[var(--muted)] transition focus:border-[var(--primary)] focus:bg-[var(--panel)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/25";
  const labelClass =
    "text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]";

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--panel)]">
      <div className="flex h-[52px] shrink-0 items-center justify-between border-b border-[var(--line)] bg-[var(--chrome)] px-4">
        <h2 className="truncate text-sm font-bold tracking-tight text-[var(--text)]">
          {headerTitle}
        </h2>
        {mode !== "empty" && (
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
            title="Cerrar detalle"
            aria-label="Cerrar detalle"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {mode === "empty" && (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--panel-soft)] text-[var(--muted)]">
            <PanelRight className="h-5 w-5" />
          </div>
          <div className="text-sm font-semibold text-[var(--text)]">
            Sin elemento seleccionado
          </div>
          <p className="mt-1 max-w-[260px] text-xs leading-relaxed text-[var(--muted)]">
            Haz clic en una tarea, historia del sprint o recurso para ver y editar su detalle aquí.
          </p>
        </div>
      )}

      {mode === "task" && task && (
        <form onSubmit={handleTaskSubmit} className="flex flex-1 flex-col gap-3.5 overflow-y-auto p-4">
          <div className="grid gap-1.5">
            <label htmlFor="task-title" className={labelClass}>
              Título
            </label>
            <input
              id="task-title"
              type="text"
              required
              autoFocus={!task.id}
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="¿Qué necesitas hacer?"
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="grid gap-1.5">
              <label htmlFor="task-priority" className={labelClass}>
                Prioridad
              </label>
              <select
                id="task-priority"
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
                className={inputClass}
              >
                {(["urgent", "high", "medium", "low"] as TaskPriority[]).map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABELS[p]}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="task-status" className={labelClass}>
                Estado
              </label>
              <select
                id="task-status"
                value={taskStatus}
                onChange={(e) => setTaskStatus(e.target.value as TaskStatus)}
                className={inputClass}
              >
                {(["todo", "doing", "blocked", "done"] as TaskStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-1.5">
            <span className={labelClass}>Fecha límite</span>
            <DatePicker value={taskDueDate} onChange={setTaskDueDate} />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="grid gap-1.5">
              <label htmlFor="task-project" className={labelClass}>
                Proyecto
              </label>
              <input
                id="task-project"
                type="text"
                value={taskProject}
                onChange={(e) => setTaskProject(e.target.value)}
                placeholder="Ej. Sprint R39"
                className={inputClass}
              />
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="task-jira" className={labelClass}>
                Historia Jira
              </label>
              <input
                id="task-jira"
                type="text"
                value={taskJiraKey}
                onChange={(e) => setTaskJiraKey(e.target.value)}
                placeholder="VD20-123"
                className={cn(inputClass, "font-mono")}
              />
            </div>
          </div>

          <div className="grid gap-1.5">
            <label htmlFor="task-tags" className={labelClass}>
              Etiquetas (coma separada)
            </label>
            <input
              id="task-tags"
              type="text"
              value={taskTags}
              onChange={(e) => setTaskTags(e.target.value)}
              placeholder="ios, seguimiento, qa"
              className={inputClass}
            />
          </div>

          <div className="grid gap-1.5">
            <label htmlFor="task-notes" className={labelClass}>
              Notas
            </label>
            <textarea
              id="task-notes"
              rows={5}
              value={taskNotes}
              onChange={(e) => setTaskNotes(e.target.value)}
              placeholder="Contexto, pasos, comentarios..."
              className={cn(inputClass, "min-h-[110px] resize-y leading-relaxed")}
            />
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-3">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-b from-[var(--primary)] to-[var(--primary-strong)] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? "Guardando..." : "Guardar cambios"}</span>
            </button>

            {task.id && (
              <button
                type="button"
                onClick={() => onDeleteTask(task as Task)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-500/12 px-3 py-2 text-xs font-semibold text-red-500 transition hover:bg-red-600 hover:text-white"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Eliminar</span>
              </button>
            )}
          </div>
        </form>
      )}

      {mode === "vault" && vault && (
        <form onSubmit={handleVaultSubmit} className="flex flex-1 flex-col gap-3.5 overflow-y-auto p-4">
          <div className="grid grid-cols-[1fr_130px] gap-2.5">
            <div className="grid gap-1.5">
              <label htmlFor="vault-title" className={labelClass}>
                Título
              </label>
              <input
                id="vault-title"
                type="text"
                required
                autoFocus={!vault.id}
                value={vaultTitle}
                onChange={(e) => setVaultTitle(e.target.value)}
                placeholder="Nombre del recurso"
                className={inputClass}
              />
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="vault-type" className={labelClass}>
                Tipo
              </label>
              <select
                id="vault-type"
                value={vaultType}
                onChange={(e) => setVaultType(e.target.value as VaultType)}
                className={inputClass}
              >
                {(["link", "runbook", "command", "note"] as VaultType[]).map((t) => (
                  <option key={t} value={t}>
                    {VAULT_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="grid gap-1.5">
              <label htmlFor="vault-url" className={labelClass}>
                URL
              </label>
              <input
                id="vault-url"
                type="text"
                value={vaultUrl}
                onChange={(e) => setVaultUrl(e.target.value)}
                placeholder="https://..."
                className={inputClass}
              />
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="vault-user" className={labelClass}>
                Usuario / Ref
              </label>
              <input
                id="vault-user"
                type="text"
                value={vaultUser}
                onChange={(e) => setVaultUser(e.target.value)}
                placeholder="usuario o ambiente"
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid gap-1.5">
            <label htmlFor="vault-tags" className={labelClass}>
              Etiquetas
            </label>
            <input
              id="vault-tags"
              type="text"
              value={vaultTags}
              onChange={(e) => setVaultTags(e.target.value)}
              placeholder="git, deploy, vpn"
              className={inputClass}
            />
          </div>

          <div className="grid gap-1.5">
            <label htmlFor="vault-content" className={labelClass}>
              Contenido
            </label>
            <textarea
              id="vault-content"
              rows={6}
              value={vaultContent}
              onChange={(e) => setVaultContent(e.target.value)}
              placeholder="Comando, pasos o notas..."
              className={cn(
                inputClass,
                "min-h-[130px] resize-y leading-relaxed",
                vaultType === "command" && "font-mono text-xs"
              )}
            />
            {vaultType === "command" && (
              <p className="text-[11.5px] text-[var(--muted)]">
                Tip: usa placeholders como{" "}
                <code className="rounded bg-[var(--panel-soft)] px-1 font-mono">{"{{rama}}"}</code>{" "}
                para rellenarlos al copiar.
              </p>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-3">
            <button
              type="button"
              onClick={() => setVaultFavorite((prev) => !prev)}
              className={cn(
                "mr-auto inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition",
                vaultFavorite
                  ? "border-amber-500/40 bg-amber-500/12 text-amber-500"
                  : "border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]"
              )}
            >
              <Star className={cn("h-3.5 w-3.5", vaultFavorite && "fill-current")} />
              <span>Favorito</span>
            </button>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-b from-[var(--primary)] to-[var(--primary-strong)] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Guardar</span>
            </button>

            {vault.id && (
              <>
                <button
                  type="button"
                  onClick={handleCopyVault}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line-strong)] bg-[var(--panel-soft)] px-3 py-2 text-xs font-medium text-[var(--text)] hover:bg-[var(--card-hover)]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copiar</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!confirm("¿Eliminar este recurso?")) return;
                    await onDeleteVault(vault as VaultEntry);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-500/12 px-3 py-2 text-xs font-semibold text-red-500 transition hover:bg-red-600 hover:text-white"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        </form>
      )}

      {mode === "jira" && jiraIssue && (
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
          <div className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="rounded-md border border-[var(--primary-border)] bg-[var(--primary-soft)] px-2 py-0.5 font-mono text-xs font-bold text-[var(--primary)]">
                  {jiraIssue.key}
                </span>
                {isJiraFlagged && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-red-500/40 bg-red-500/12 px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-red-600 dark:text-red-400">
                    <Flag className="h-3 w-3 fill-current" />
                    Impedimento
                  </span>
                )}
                <CopyActions issueKey={jiraIssue.key} title={jiraIssue.summary} onCopied={onNotify} />
              </span>
              {(jiraDetail?.browseUrl || jiraIssue.browseUrl) && (
                <a
                  href={(jiraDetail?.browseUrl || jiraIssue.browseUrl) ?? "#"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--primary)] transition hover:brightness-110"
                >
                  <span>Abrir en Jira</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
            <h3 className="text-[15px] font-bold leading-snug text-[var(--text)]">
              {jiraIssue.summary}
            </h3>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-[var(--line)] bg-[var(--panel-soft)] p-2.5">
              <div className="flex items-center justify-between gap-1">
                <label htmlFor="jira-detail-status" className={labelClass}>
                  Estado
                </label>
                {jiraTransitionsLoading && (
                  <Loader2 className="h-3 w-3 animate-spin text-[var(--muted)]" />
                )}
              </div>
              {onRequestJiraTransition && jiraTransitions.length > 0 ? (
                <select
                  id="jira-detail-status"
                  value=""
                  onChange={(event) => {
                    const chosen = jiraTransitions.find((item) => item.id === event.target.value);
                    if (chosen) onRequestJiraTransition(jiraIssue, chosen);
                  }}
                  className="mt-1 w-full rounded-lg border border-[var(--line-strong)] bg-[var(--panel)] px-2 py-1 text-[12.5px] font-semibold text-[var(--text)] outline-none transition hover:border-[var(--primary)] focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/20"
                >
                  <option value="">{currentJiraStatus || "Sin estado"}</option>
                  {jiraTransitions
                    .filter(
                      (item) =>
                        normalizeStatusLabel(item.toStatus) !== normalizeStatusLabel(currentJiraStatus)
                    )
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        → {item.toStatus}
                      </option>
                    ))}
                </select>
              ) : (
                <div className="mt-1 text-[13px] font-semibold text-[var(--text)]">
                  {currentJiraStatus || "—"}
                </div>
              )}
              {(() => {
                if (!onRequestJiraTransition || !quickTransitionStatus) return null;
                if (
                  normalizeStatusLabel(currentJiraStatus) ===
                  normalizeStatusLabel(quickTransitionStatus)
                ) {
                  return null;
                }
                const quickMatch = findMatchingTransition(jiraTransitions, quickTransitionStatus);
                if (!quickMatch) return null;
                return (
                  <button
                    type="button"
                    onClick={() => onRequestJiraTransition(jiraIssue, quickMatch)}
                    className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-500/20 dark:text-emerald-300"
                  >
                    <ArrowRight className="h-3 w-3" />
                    <span>{quickMatch.toStatus}</span>
                  </button>
                );
              })()}
            </div>
            <div className="rounded-xl border border-[var(--line)] bg-[var(--panel-soft)] p-2.5">
              <div className={labelClass}>Prioridad</div>
              <div className="mt-1 flex items-center gap-2 text-[13px] font-semibold text-[var(--text)]">
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    getJiraPrioritySignal(jiraIssue.priority) === "high"
                      ? "bg-red-500"
                      : getJiraPrioritySignal(jiraIssue.priority) === "medium"
                        ? "bg-amber-500"
                        : getJiraPrioritySignal(jiraIssue.priority) === "low"
                          ? "bg-emerald-500"
                          : "bg-slate-400"
                  )}
                />
                <span>{jiraIssue.priority || "—"}</span>
              </div>
            </div>
            <div className="rounded-xl border border-[var(--line)] bg-[var(--panel-soft)] p-2.5">
              <div className={labelClass}>Responsable</div>
              <div className="mt-1 truncate text-[13px] font-semibold text-[var(--text)]">
                {jiraIssue.assignee || "Sin asignar"}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--line)] bg-[var(--panel-soft)] p-2.5">
              <div className={labelClass}>Story Points</div>
              <div className="mt-1 text-[13px] font-semibold text-[var(--text)]">
                {(() => {
                  const sp = getStoryPointsValue(jiraDetail?.storyPoints ?? jiraIssue.storyPoints);
                  return sp === null ? "Sin estimar" : `${sp} SP`;
                })()}
              </div>
            </div>
          </div>

          {onSaveJiraPrivateNote && onCreateJiraReminder && onDeleteJiraReminder && (
            <JiraPrivateNotes
              issue={jiraIssue}
              note={jiraPrivateNote}
              reminders={jiraIssueReminders}
              onSaveNote={onSaveJiraPrivateNote}
              onCreateReminder={onCreateJiraReminder}
              onDeleteReminder={onDeleteJiraReminder}
            />
          )}

          {jiraDetail?.labels && jiraDetail.labels.length > 0 && (
            <div className="grid gap-1.5">
              <span className={labelClass}>Etiquetas</span>
              <div className="flex flex-wrap gap-1.5">
                {jiraDetail.labels.map((lbl) => (
                  <span
                    key={lbl}
                    className="rounded-md border border-[var(--line)] bg-[var(--panel-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]"
                  >
                    {lbl}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="grid gap-1.5">
            <span className={labelClass}>Descripción</span>
            {jiraDetailLoading && !jiraDetail ? (
              <div className="h-28 animate-pulse rounded-xl border border-[var(--line)] bg-[var(--panel-soft)]" />
            ) : (
              <div
                className="jira-doc max-h-[320px] overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--panel-soft)] p-3.5 text-[13px] leading-relaxed text-[var(--text-secondary)]"
                dangerouslySetInnerHTML={{ __html: adfToHtml(jiraDetail?.description) }}
              />
            )}
          </div>

          <div className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className={labelClass}>
                Comentarios ({jiraDetail?.comments?.length || 0})
              </span>
              {jiraDetail?.comments && jiraDetail.comments.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllComments((prev) => !prev)}
                  className="text-[11px] font-semibold text-[var(--primary)] hover:underline"
                >
                  {showAllComments ? "Ver últimos 5" : `Ver todos (${jiraDetail.comments.length})`}
                </button>
              )}
            </div>
            {jiraDetail?.comments && jiraDetail.comments.length > 0 ? (
              <div className="grid gap-2">
                {(showAllComments ? jiraDetail.comments : jiraDetail.comments.slice(-5)).map((comment) => (
                  <div
                    key={comment.id}
                    className="rounded-xl border border-[var(--line)] bg-[var(--panel-soft)] p-3 text-xs"
                  >
                    <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                      <strong className="text-[var(--text)]">{comment.author}</strong>
                      <span>{(comment.created || "").slice(0, 10)}</span>
                    </div>
                    <div
                      className="jira-doc text-[12.5px] text-[var(--text-secondary)]"
                      dangerouslySetInnerHTML={{ __html: adfToHtml(comment.body) }}
                    />
                  </div>
                ))}
              </div>
            ) : !jiraDetailLoading ? (
              <p className="text-xs text-[var(--muted)]">Todavía no hay comentarios en esta historia.</p>
            ) : null}

            {onAddJiraComment && (
              <form onSubmit={handleSubmitComment} className="mt-1 grid gap-2">
                <textarea
                  rows={2}
                  value={commentText}
                  onChange={(event) => setCommentText(event.target.value)}
                  onKeyDown={(event) => {
                    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                      event.preventDefault();
                      void handleSubmitComment();
                    }
                  }}
                  disabled={commentSending}
                  placeholder="Escribe un comentario para Jira… (⌘/Ctrl + Enter para enviar)"
                  className={cn(inputClass, "min-h-[68px] resize-y text-xs leading-relaxed")}
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--muted)]">
                    Se publica en Jira a tu nombre
                  </span>
                  <button
                    type="submit"
                    disabled={commentSending || !commentText.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-45"
                  >
                    {commentSending ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Enviando…</span>
                      </>
                    ) : (
                      <>
                        <Send className="h-3.5 w-3.5" />
                        <span>Comentar</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-3">
            <button
              type="button"
              onClick={() => onCreateTaskFromJira(jiraIssue)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-b from-[var(--primary)] to-[var(--primary-strong)] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:brightness-110"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Crear tarea</span>
            </button>
            {onRequestJiraFlag && (
              <button
                type="button"
                onClick={() => onRequestJiraFlag(jiraIssue, !isJiraFlagged)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition",
                  isJiraFlagged
                    ? "border-red-500/40 bg-red-500/12 text-red-600 hover:bg-red-500/20 dark:text-red-400"
                    : "border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                )}
              >
                {isJiraFlagged ? (
                  <>
                    <FlagOff className="h-3.5 w-3.5" />
                    <span>Quitar impedimento</span>
                  </>
                ) : (
                  <>
                    <Flag className="h-3.5 w-3.5" />
                    <span>Impedimento</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => onRefreshJiraDetail(jiraIssue.key)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line-strong)] bg-[var(--panel-soft)] px-3 py-2 text-xs font-medium text-[var(--text)] hover:bg-[var(--card-hover)]"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", jiraDetailLoading && "animate-spin")} />
              <span>Actualizar</span>
            </button>
          </div>
        </div>
      )}

      {placeholderModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPlaceholderModal(null);
          }}
        >
          <form
            onSubmit={confirmPlaceholderCopy}
            className="animate-pop-in w-full max-w-md rounded-2xl border border-[var(--line-strong)] bg-[var(--panel)] p-5 shadow-2xl"
          >
            <h3 className="text-sm font-bold text-[var(--text)]">
              Completar variables del comando
            </h3>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Rellena los valores para copiar el comando listo para ejecutar.
            </p>
            <div className="mt-4 grid gap-3">
              {placeholderModal.keys.map((key) => (
                <div key={key} className="grid gap-1">
                  <label className={labelClass}>{key}</label>
                  <input
                    type="text"
                    autoFocus={placeholderModal.keys[0] === key}
                    value={placeholderModal.values[key] || ""}
                    onChange={(e) =>
                      setPlaceholderModal((prev) =>
                        prev
                          ? { ...prev, values: { ...prev.values, [key]: e.target.value } }
                          : null
                      )
                    }
                    className={cn(inputClass, "font-mono")}
                    placeholder={`Valor para ${key}`}
                  />
                </div>
              ))}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPlaceholderModal(null)}
                className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--text)]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Copiar comando</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
