import { useRef, useState, type ReactNode } from "react";
import { ArrowRight, CheckCircle2, Trash2 } from "lucide-react";
import { cn } from "../lib/utils";

interface SwipeToDeleteProps {
  active: boolean;
  onSelect: () => void;
  onDelete: () => void;
  onSwipeRight?: () => void;
  swipeRightLabel?: string;
  children: ReactNode;
}

const MAX_REVEAL = 96;
const COMPLETE_THRESHOLD = 76;
const MAX_RIGHT_OFFSET = 148;

/**
 * Tarjeta que se desliza a la izquierda para mostrar «Eliminar» y, cuando se indica
 * `onSwipeRight`, a la derecha para ejecutar una acción rápida (p. ej. completar).
 * Los elementos internos con `data-status-toggle` o `data-no-swipe` no inician el gesto.
 */
export function SwipeToDelete({
  active,
  onSelect,
  onDelete,
  onSwipeRight,
  swipeRightLabel = "Completar",
  children
}: SwipeToDeleteProps) {
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const skipClickRef = useRef(false);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if ((event.target as HTMLElement).closest("a, input, select, textarea, [data-status-toggle], [data-no-swipe]")) {
      return;
    }

    const startX = event.clientX;
    const startY = event.clientY;
    const startedOpen = open;
    const startOffset = startedOpen ? -MAX_REVEAL : 0;
    let decided: "horizontal" | "vertical" | null = null;
    let latestOffset = startOffset;

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;

      if (!decided) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.15) {
          decided = "horizontal";
          setDragging(true);
        } else {
          decided = "vertical";
          return;
        }
      }

      if (decided !== "horizontal") return;

      const raw = startOffset + dx;
      let next = 0;
      if (startedOpen) {
        // Si «Eliminar» estaba abierto, arrastrar a la derecha solo lo cierra sin disparar onSwipeRight.
        next = Math.max(-MAX_REVEAL, Math.min(0, raw));
      } else if (raw <= 0) {
        next = Math.max(-MAX_REVEAL, raw);
      } else if (onSwipeRight) {
        next =
          raw <= COMPLETE_THRESHOLD
            ? raw
            : Math.min(MAX_RIGHT_OFFSET, COMPLETE_THRESHOLD + (raw - COMPLETE_THRESHOLD) * 0.45);
      }

      latestOffset = next;
      setOffset(next);
    };

    const finish = (cancelled: boolean) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);

      if (decided !== "horizontal") return;

      skipClickRef.current = true;
      window.setTimeout(() => {
        skipClickRef.current = false;
      }, 0);

      setDragging(false);

      if (!cancelled && onSwipeRight && latestOffset >= COMPLETE_THRESHOLD) {
        setOpen(false);
        setOffset(0);
        onSwipeRight();
      } else if (!cancelled && latestOffset <= -48) {
        setOpen(true);
        setOffset(-MAX_REVEAL);
      } else {
        setOpen(false);
        setOffset(0);
      }
    };

    const onUp = () => finish(false);
    const onCancel = () => finish(true);

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  const rightReady = offset >= COMPLETE_THRESHOLD;

  return (
    <div
      className={cn(
        "relative shrink-0 overflow-clip rounded-xl border bg-[var(--card-bg)] shadow-sm transition-shadow",
        active
          ? "border-[var(--primary)] ring-1 ring-[var(--primary)] shadow-md"
          : "border-[var(--line)] hover:border-[var(--line-strong)] hover:shadow-md"
      )}
    >
      {offset <= 0 && (
        <button
          type="button"
          tabIndex={open ? 0 : -1}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="absolute inset-y-0 right-0 flex w-24 items-center justify-center gap-1.5 bg-red-600 text-xs font-bold text-white transition hover:bg-red-700"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Eliminar</span>
        </button>
      )}

      {onSwipeRight && offset > 0 && (
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 flex items-center pl-3.5 text-white transition-colors",
            rightReady
              ? "bg-gradient-to-r from-emerald-600 to-teal-500"
              : "bg-gradient-to-r from-emerald-600/80 to-teal-500/75"
          )}
        >
          <span
            className={cn(
              "inline-flex items-center gap-1.5 text-xs font-semibold tracking-tight transition-transform",
              rightReady ? "scale-105 opacity-100" : "opacity-90"
            )}
          >
            {rightReady ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <ArrowRight className="h-4 w-4 shrink-0" />
            )}
            <span className="truncate">{swipeRightLabel}</span>
          </span>
        </div>
      )}

      <div
        role="button"
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onClickCapture={(event) => {
          if (skipClickRef.current) {
            skipClickRef.current = false;
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        onClick={() => {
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
        style={offset !== 0 ? { transform: `translateX(${offset}px)` } : undefined}
        className={cn(
          "relative z-10 cursor-pointer touch-pan-y select-none bg-[var(--card-bg)] py-3.5 pl-4 pr-3.5 text-left hover:bg-[var(--card-hover)]",
          dragging ? "transition-none" : "transition-transform duration-200 ease-out",
          active && "bg-[color-mix(in_srgb,var(--card-bg)_92%,var(--primary)_8%)]"
        )}
      >
        {children}
      </div>
    </div>
  );
}
