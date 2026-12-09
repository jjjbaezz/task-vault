import { useRef, useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { cn } from "../lib/utils";

interface SwipeToDeleteProps {
  active: boolean;
  onSelect: () => void;
  onDelete: () => void;
  children: ReactNode;
}

const MAX_REVEAL = 96;

/**
 * Tarjeta que se desliza a la izquierda para mostrar el botón «Eliminar».
 * Los elementos internos con `data-status-toggle` o `data-no-swipe` no inician el gesto.
 */
export function SwipeToDelete({ active, onSelect, onDelete, children }: SwipeToDeleteProps) {
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState(false);
  const draggingRef = useRef(false);
  const skipClickRef = useRef(false);
  const startXRef = useRef(0);
  const startOffsetRef = useRef(0);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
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
          "relative z-10 cursor-pointer touch-pan-y bg-[var(--card-bg)] py-3.5 pl-4 pr-3.5 text-left transition-transform duration-150 ease-out hover:bg-[var(--card-hover)]",
          active && "bg-[color-mix(in_srgb,var(--card-bg)_92%,var(--primary)_8%)]"
        )}
      >
        {children}
      </div>
    </div>
  );
}
