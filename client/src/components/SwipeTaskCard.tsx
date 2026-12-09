import { useId, useRef, useState } from "react";
import { Check, ChevronDown, StickyNote, Trash2 } from "lucide-react";
import type { Task } from "../types";
import {
  cn,
  formatShortDate,
  getTaskPrioritySignal,
  PRIORITY_LABELS,
  STATUS_LABELS,
  todayString
} from "../lib/utils";

interface SwipeTaskCardProps {
  task: Task;
  active: boolean;
  onSelect: () => void;
  onToggleStatus: (task: Task) => void;
  onDelete: (task: Task) => void;
}

const MAX_REVEAL = 96;

export function SwipeTaskCard({
  task,
  active,
  onSelect,
  onToggleStatus,
  onDelete
}: SwipeTaskCardProps) {
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const notesId = useId();
  const draggingRef = useRef(false);
  const skipClickRef = useRef(false);
  const startXRef = useRef(0);
  const startOffsetRef = useRef(0);

  const level = getTaskPrioritySignal(task.priority);
  const isDone = task.status === "done";
  const isOverdue = !isDone && Boolean(task.dueDate && task.dueDate < todayString());
  const notes = (task.notes || "").trim();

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

  const priorityBadgeClass =
    task.priority === "urgent"
      ? "border-red-500/35 bg-red-500/12 text-red-600 dark:text-red-400"
      : task.priority === "high"
        ? "border-orange-500/35 bg-orange-500/12 text-orange-600 dark:text-orange-400"
        : task.priority === "medium"
          ? "border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300"
          : "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";

  const statusBadgeClass = isDone
    ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
    : task.status === "doing"
      ? "border-[var(--primary-border)] bg-[var(--primary-soft)] text-[var(--primary)]"
      : task.status === "blocked"
        ? "border-red-500/35 bg-red-500/12 text-red-600 dark:text-red-400"
        : "border-[var(--line)] bg-[var(--panel-soft)] text-[var(--text-secondary)] hover:border-[var(--primary)] hover:text-[var(--primary)]";

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    // Los controles internos y el texto de las notas no inician el gesto de deslizar.
    if ((event.target as HTMLElement).closest("[data-status-toggle], [data-no-swipe]")) return;
    startXRef.current = event.clientX;
    startOffsetRef.current = open ? -MAX_REVEAL : 0;
    draggingRef.current = false;

    const onMove = (moveEvent: PointerEvent) => {
      const delta = moveEvent.clientX - startXRef.current;
      if (Math.abs(delta) > 5) {
        draggingRef.current = true;
      }
      if (!draggingRef.current) return;
      const next = Math.max(-MAX_REVEAL, Math.min(0, startOffsetRef.current + delta));
      setOffset(next);
    };

    const onUp = (upEvent: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (!draggingRef.current) return;
      skipClickRef.current = true;
      const finalVal = Math.max(
        -MAX_REVEAL,
        Math.min(0, startOffsetRef.current + (upEvent.clientX - startXRef.current))
      );
      if (finalVal <= -48) {
        setOpen(true);
        setOffset(-MAX_REVEAL);
      } else {
        setOpen(false);
        setOffset(0);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <div
      className={cn(
        "relative shrink-0 overflow-clip rounded-xl border bg-[var(--card-bg)] shadow-sm transition-shadow",
        active
          ? "border-[var(--primary)] ring-1 ring-[var(--primary)] shadow-md"
          : "border-[var(--line)] hover:border-[var(--line-strong)] hover:shadow-md"
      )}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onDelete(task);
        }}
        className="absolute inset-y-0 right-0 flex w-24 items-center justify-center gap-1.5 bg-red-600 text-xs font-bold text-white transition hover:bg-red-700"
      >
        <Trash2 className="h-3.5 w-3.5" />
        <span>Eliminar</span>
      </button>

      <div
        role="button"
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onClick={() => {
          if (skipClickRef.current) {
            skipClickRef.current = false;
            return;
          }
          if (open) {
            setOpen(false);
            setOffset(0);
            return;
          }
          onSelect();
        }}
        onKeyDown={(e) => {
          // Solo cuando el foco está en la tarjeta, no en un botón interno.
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect();
          }
        }}
        style={{ transform: `translateX(${offset}px)` }}
        className={cn(
          "relative z-10 cursor-pointer touch-pan-y bg-[var(--card-bg)] py-3.5 pl-4 pr-3.5 transition-transform duration-150 ease-out hover:bg-[var(--card-hover)]",
          active && "bg-[color-mix(in_srgb,var(--card-bg)_92%,var(--primary)_8%)]"
        )}
      >
        <span className={cn("absolute inset-y-0 left-0 w-1", accentBar)} aria-hidden="true" />

        <div className="flex items-start justify-between gap-3">
          <span
            className={cn(
              "line-clamp-2 text-[14px] font-semibold leading-snug text-[var(--text)]",
              isDone && "text-[var(--muted)] line-through"
            )}
          >
            {task.title}
          </span>
          <span className="inline-flex shrink-0 items-center gap-2">
            <span
              className={cn("h-2 w-2 rounded-full", signalDot)}
              title={`Prioridad ${PRIORITY_LABELS[task.priority] || task.priority}`}
            />
            <span
              className={cn(
                "rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                priorityBadgeClass
              )}
            >
              {PRIORITY_LABELS[task.priority] || task.priority}
            </span>
          </span>
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-status-toggle="true"
              onClick={(e) => {
                e.stopPropagation();
                onToggleStatus(task);
              }}
              title={isDone ? "Marcar como pendiente" : "Marcar como hecha"}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wide transition",
                statusBadgeClass
              )}
            >
              {isDone && <Check className="h-3 w-3" />}
              <span>{STATUS_LABELS[task.status] || task.status}</span>
            </button>

            {task.jiraIssueKey && (
              <span className="rounded-md border border-[var(--primary-border)] bg-[var(--primary-soft)] px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-[var(--primary)]">
                {task.jiraIssueKey}
              </span>
            )}

            {task.project && (
              <span className="max-w-[140px] truncate text-[11.5px] text-[var(--muted)]">
                {task.project}
              </span>
            )}

            {notes && (
              <button
                type="button"
                data-no-swipe="true"
                onClick={(e) => {
                  e.stopPropagation();
                  setNotesOpen((value) => !value);
                }}
                aria-expanded={notesOpen}
                aria-controls={notesId}
                title={notesOpen ? "Ocultar notas" : "Ver notas"}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold transition",
                  notesOpen
                    ? "border-[var(--primary-border)] bg-[var(--primary-soft)] text-[var(--primary)]"
                    : "border-[var(--line)] text-[var(--muted)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                )}
              >
                <StickyNote className="h-3 w-3" />
                Notas
                <ChevronDown className={cn("h-3 w-3 transition-transform", notesOpen && "rotate-180")} />
              </button>
            )}
          </div>

          <span
            className={cn(
              "shrink-0 text-[12px] font-medium",
              isOverdue ? "font-semibold text-red-500" : "text-[var(--muted)]"
            )}
          >
            {isOverdue ? `Vencida · ${formatShortDate(task.dueDate)}` : formatShortDate(task.dueDate)}
          </span>
        </div>

        {notes && notesOpen && (
          <div
            id={notesId}
            data-no-swipe="true"
            onClick={(e) => e.stopPropagation()}
            className="mt-2.5 max-h-48 cursor-text select-text overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-[var(--line)] bg-[var(--panel-soft)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--text-secondary)]"
          >
            {notes}
          </div>
        )}
      </div>
    </div>
  );
}
