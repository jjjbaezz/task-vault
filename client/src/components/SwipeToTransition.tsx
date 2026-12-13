import { useRef, useState, type ReactNode } from "react";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { cn } from "../lib/utils";

interface SwipeToTransitionProps {
  targetLabel: string;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
  onTrigger: () => void;
  children: ReactNode;
}

const TRIGGER_THRESHOLD = 76;
const MAX_OFFSET = 148;

/**
 * Envuelve una fila o tarjeta de Jira para que al arrastrar a la derecha revele
 * la acción rápida de cambio de estado y, al soltar tras el umbral, dispare el modal de confirmación.
 */
export function SwipeToTransition({
  targetLabel,
  disabled = false,
  compact = false,
  className,
  onTrigger,
  children
}: SwipeToTransitionProps) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const skipClickRef = useRef(false);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("a, input, select, textarea, [data-no-swipe]")) return;

    const startX = event.clientX;
    const startY = event.clientY;
    let decided: "horizontal" | "vertical" | null = null;
    let latestOffset = 0;

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;

      if (!decided) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.15) {
          decided = "horizontal";
          setDragging(true);
        } else {
          decided = "vertical";
          return;
        }
      }

      if (decided !== "horizontal") return;
      if (dx <= 0) {
        latestOffset = 0;
        setOffset(0);
        return;
      }

      // Resistencia suave una vez superado el umbral para transmitir confirmación táctil.
      const clamped =
        dx <= TRIGGER_THRESHOLD
          ? dx
          : Math.min(MAX_OFFSET, TRIGGER_THRESHOLD + (dx - TRIGGER_THRESHOLD) * 0.45);
      latestOffset = clamped;
      setOffset(clamped);
    };

    const finish = (cancelled: boolean) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);

      const triggered = !cancelled && decided === "horizontal" && latestOffset >= TRIGGER_THRESHOLD;
      if (decided === "horizontal") {
        skipClickRef.current = true;
        window.setTimeout(() => {
          skipClickRef.current = false;
        }, 0);
      }

      setDragging(false);
      setOffset(0);

      if (triggered) {
        onTrigger();
      }
    };

    const onUp = () => finish(false);
    const onCancel = () => finish(true);

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  const ready = offset >= TRIGGER_THRESHOLD;

  return (
    <div
      className={cn(
        "relative overflow-clip",
        compact ? "rounded-lg" : "rounded-xl",
        className
      )}
    >
      {!disabled && offset > 0 && (
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 flex items-center pl-3.5 text-white transition-colors",
            ready
              ? "bg-gradient-to-r from-emerald-600 to-teal-500"
              : "bg-gradient-to-r from-emerald-600/80 to-indigo-600/75"
          )}
        >
          <span
            className={cn(
              "inline-flex items-center gap-1.5 font-semibold tracking-tight transition-transform",
              compact ? "text-[11.5px]" : "text-xs",
              ready ? "scale-105 opacity-100" : "opacity-90"
            )}
          >
            {ready ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <ArrowRight className="h-4 w-4 shrink-0" />}
            <span className="truncate">{targetLabel}</span>
          </span>
        </div>
      )}

      <div
        onPointerDown={handlePointerDown}
        onClickCapture={(event) => {
          if (skipClickRef.current) {
            skipClickRef.current = false;
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        style={offset > 0 ? { transform: `translateX(${offset}px)` } : undefined}
        className={cn(
          "relative z-10 touch-pan-y select-none",
          compact ? "rounded-lg bg-[var(--panel)]" : "rounded-xl",
          dragging ? "transition-none" : "transition-transform duration-200 ease-out"
        )}
      >
        {children}
      </div>
    </div>
  );
}
