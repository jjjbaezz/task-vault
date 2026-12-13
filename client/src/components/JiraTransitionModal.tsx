import { useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, Check, ExternalLink, Loader2, RefreshCw, X } from "lucide-react";
import type { JiraIssue, JiraTransition, JiraUser } from "../types";
import { api } from "../lib/api";
import {
  cn,
  findMatchingTransition,
  isJiraIssueMine,
  normalizeStatusLabel
} from "../lib/utils";

export type JiraTransitionRequest =
  | { mode: "quick"; issue: JiraIssue; targetStatus: string }
  | { mode: "explicit"; issue: JiraIssue; transition: JiraTransition };

interface JiraTransitionModalProps {
  request: JiraTransitionRequest | null;
  currentUser: JiraUser | null;
  onClose: () => void;
  onConfirm: (issue: JiraIssue, transition: JiraTransition) => Promise<void>;
}

export function JiraTransitionModal({
  request,
  currentUser,
  onClose,
  onConfirm
}: JiraTransitionModalProps) {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [transitions, setTransitions] = useState<JiraTransition[]>([]);
  const [selected, setSelected] = useState<JiraTransition | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!request) return;
    setSubmitError(null);
    setLoadError(null);

    if (request.mode === "explicit") {
      setLoading(false);
      setTransitions([request.transition]);
      setSelected(request.transition);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setTransitions([]);
    setSelected(null);

    api
      .getJiraIssueTransitions(request.issue.key)
      .then((res) => {
        if (cancelled) return;
        const list = res.transitions || [];
        setTransitions(list);
        const match = findMatchingTransition(list, request.targetStatus);
        setSelected(match);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : "No se pudieron consultar los estados en Jira");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [request, reloadTick]);

  useEffect(() => {
    if (!request) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [request, submitting, onClose]);

  if (!request) return null;

  const { issue } = request;
  const alreadyInTarget =
    request.mode === "quick" &&
    normalizeStatusLabel(issue.status) === normalizeStatusLabel(request.targetStatus);
  const notMine = isJiraIssueMine(issue, currentUser) === false;
  const isUnassigned = !issue.assignee || issue.assignee === "Sin asignar";

  const handleConfirm = async () => {
    if (!selected || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onConfirm(issue, selected);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "No se pudo cambiar el estado en Jira");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="jira-transition-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <div className="animate-pop-in w-full max-w-md rounded-2xl border border-[var(--line-strong)] bg-[var(--panel)] p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="rounded-md border border-[var(--primary-border)] bg-[var(--primary-soft)] px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--primary)]">
                {issue.key}
              </span>
              <h3 id="jira-transition-title" className="text-sm font-bold text-[var(--text)]">
                Confirmar cambio de estado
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
          {notMine && !alreadyInTarget && (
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
                      Actualmente figura como <strong>Sin asignar</strong>. Verifica que realmente quieras cambiar su
                      estado.
                    </>
                  ) : (
                    <>
                      Está asignada a <strong>{issue.assignee}</strong>. Verifica que realmente quieras cambiar su
                      estado.
                    </>
                  )}
                </p>
              </div>
            </div>
          )}

          {alreadyInTarget ? (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-700 dark:text-emerald-300">
              Esta historia ya está en <strong>{issue.status}</strong>.
            </div>
          ) : loading ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-[var(--line)] bg-[var(--panel-soft)] p-4 text-xs text-[var(--muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--primary)]" />
              <span>Consultando transiciones disponibles en Jira…</span>
            </div>
          ) : loadError ? (
            <div className="grid gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-600 dark:text-red-400">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{loadError}</span>
              </div>
              <button
                type="button"
                onClick={() => setReloadTick((n) => n + 1)}
                className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-red-500/30 bg-[var(--panel)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--text)] hover:bg-[var(--panel-soft)]"
              >
                <RefreshCw className="h-3 w-3" />
                Reintentar
              </button>
            </div>
          ) : selected ? (
            <div className="grid gap-3">
              <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--panel-soft)] px-3.5 py-3">
                <span className="rounded-md border border-[var(--line-strong)] bg-[var(--panel)] px-2.5 py-1 text-xs font-semibold text-[var(--text-secondary)]">
                  {issue.status || "Sin estado"}
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-[var(--muted)]" />
                <span className="rounded-md border border-emerald-500/40 bg-emerald-500/12 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  {selected.toStatus}
                </span>
              </div>

              {selected.requiredFields.length > 0 && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <div className="font-semibold">Esta transición requiere campos en Jira:</div>
                    <div className="mt-0.5 text-[11.5px] opacity-90">
                      {selected.requiredFields.join(", ")}. Si falla al confirmar, puedes completarla directo en Jira.
                    </div>
                  </div>
                </div>
              )}

              {submitError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{submitError}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="grid gap-3">
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                Desde <strong>{issue.status || "este estado"}</strong> Jira no permite pasar directo a{" "}
                <strong>{request.mode === "quick" ? request.targetStatus : ""}</strong>.
              </div>
              {transitions.length > 0 ? (
                <div className="grid gap-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                    Transiciones disponibles ahora
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {transitions.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelected(item)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line-strong)] bg-[var(--panel-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text)] transition hover:border-[var(--primary)] hover:bg-[var(--primary-soft)] hover:text-[var(--primary)]"
                      >
                        <ArrowRight className="h-3 w-3" />
                        <span>{item.toStatus}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[var(--muted)]">
                  Jira no devolvió transiciones disponibles para esta historia con tu usuario.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          {issue.browseUrl && (!selected || selected.requiredFields.length > 0 || submitError) && (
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

          {!alreadyInTarget && selected && (
            <button
              type="button"
              onClick={handleConfirm}
              disabled={submitting}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-b px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-60",
                notMine
                  ? "from-amber-600 to-amber-700"
                  : "from-emerald-600 to-emerald-700"
              )}
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Cambiando…</span>
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>{notMine ? "Sí, cambiar estado" : "Confirmar cambio"}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
