import { useEffect, useState } from "react";
import { AlertTriangle, ExternalLink, Flag, FlagOff, Loader2, X } from "lucide-react";
import type { JiraIssue, JiraUser } from "../types";
import { cn, isJiraIssueMine } from "../lib/utils";

export interface JiraFlagRequest {
  issue: JiraIssue;
  flagged: boolean;
}

interface JiraFlagModalProps {
  request: JiraFlagRequest | null;
  currentUser: JiraUser | null;
  onClose: () => void;
  onConfirm: (issue: JiraIssue, flagged: boolean, reason: string) => Promise<void>;
}

export function JiraFlagModal({
  request,
  currentUser,
  onClose,
  onConfirm
}: JiraFlagModalProps) {
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!request) return;
    setReason("");
    setError(null);
    setSubmitting(false);
  }, [request]);

  useEffect(() => {
    if (!request) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [request, submitting, onClose]);

  if (!request) return null;

  const { issue, flagged } = request;
  const notMine = isJiraIssueMine(issue, currentUser) === false;
  const isUnassigned = !issue.assignee || issue.assignee === "Sin asignar";

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm(issue, flagged, reason.trim());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo actualizar el impedimento en Jira");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="jira-flag-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="animate-pop-in w-full max-w-md rounded-2xl border border-[var(--line-strong)] bg-[var(--panel)] p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="rounded-md border border-[var(--primary-border)] bg-[var(--primary-soft)] px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--primary)]">
                {issue.key}
              </span>
              <h3 id="jira-flag-title" className="text-sm font-bold text-[var(--text)]">
                {flagged ? "Marcar impedimento en Jira" : "Quitar impedimento en Jira"}
              </h3>
            </div>
            <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[var(--muted)]">
              {issue.summary}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Cerrar"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--panel-soft)] hover:text-[var(--text)] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid gap-3">
          {notMine && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-amber-500/45 bg-amber-500/12 p-3 text-xs text-amber-800 dark:text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div>
                <div className="font-bold">
                  {isUnassigned ? "Esta historia no está asignada a ti" : "Esta historia no es tuya"}
                </div>
                <p className="mt-0.5 text-[11.5px] opacity-90">
                  {isUnassigned ? (
                    <>
                      Actualmente figura como <strong>Sin asignar</strong>. Verifica que quieras modificar su bandera en
                      Jira.
                    </>
                  ) : (
                    <>
                      Está asignada a <strong>{issue.assignee}</strong>. Verifica que quieras modificar su bandera en
                      Jira.
                    </>
                  )}
                </p>
              </div>
            </div>
          )}

          <div className="grid gap-1.5">
            <label
              htmlFor="jira-flag-reason"
              className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]"
            >
              {flagged ? "Motivo del impedimento (opcional)" : "Nota de resolución (opcional)"}
            </label>
            <textarea
              id="jira-flag-reason"
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={
                flagged
                  ? "Ej. Esperando credenciales de QA o definición de endpoint..."
                  : "Ej. Dependencia resuelta, continúo con el desarrollo..."
              }
              disabled={submitting}
              className="w-full resize-none rounded-xl border border-[var(--line)] bg-[var(--panel-soft)] px-3 py-2 text-[13px] text-[var(--text)] placeholder:text-[var(--muted)] outline-none transition focus:border-[var(--primary)] focus:bg-[var(--panel)] focus:ring-2 focus:ring-[var(--primary)]/20"
            />
            <span className="text-[11px] text-[var(--muted)]">
              Si escribes un motivo, también se publicará como comentario en Jira.
            </span>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          {issue.browseUrl && error && (
            <a
              href={issue.browseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mr-auto inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[var(--primary)] transition hover:bg-[var(--primary-soft)]"
            >
              <span>Abrir en Jira</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg border border-[var(--line-strong)] bg-[var(--panel-soft)] px-3.5 py-1.5 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--card-hover)] disabled:opacity-50"
          >
            Cancelar
          </button>

          <button
            type="submit"
            disabled={submitting}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-b px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-60",
              flagged
                ? "from-red-600 to-red-700"
                : notMine
                  ? "from-amber-600 to-amber-700"
                  : "from-emerald-600 to-emerald-700"
            )}
          >
            {submitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Guardando…</span>
              </>
            ) : flagged ? (
              <>
                <Flag className="h-3.5 w-3.5" />
                <span>{notMine ? "Sí, marcar impedimento" : "Marcar impedimento"}</span>
              </>
            ) : (
              <>
                <FlagOff className="h-3.5 w-3.5" />
                <span>Quitar impedimento</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
