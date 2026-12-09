import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Info } from "lucide-react";
import { cn } from "../lib/utils";

/** Ícono ⓘ que despliega una tarjeta de información. Se cierra con clic fuera o Escape. */
export function InfoPopover({
  label,
  title,
  children,
  className
}: {
  label: string;
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [shift, setShift] = useState(0);
  const rootRef = useRef<HTMLSpanElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  // Si la tarjeta se saldría por la derecha de la ventana (p. ej. en la última columna), la corre a la izquierda.
  useLayoutEffect(() => {
    if (!open || !panelRef.current) {
      setShift(0);
      return;
    }
    const rect = panelRef.current.getBoundingClientRect();
    const overflow = rect.right - (window.innerWidth - 12);
    setShift(overflow > 0 ? Math.min(overflow, rect.left - 12) : 0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <span ref={rootRef} className={cn("relative inline-flex", className)}>
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "inline-flex h-6 w-6 items-center justify-center rounded-full transition",
          open
            ? "bg-[var(--primary-soft)] text-[var(--primary)]"
            : "text-[var(--muted)] hover:bg-[var(--panel-soft)] hover:text-[var(--primary)]"
        )}
      >
        <Info className="h-4 w-4" />
      </button>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          style={shift > 0 ? { transform: `translateX(-${shift}px)` } : undefined}
          role="dialog"
          aria-label={title || label}
          className="absolute left-0 top-full z-40 mt-2 w-[min(26rem,calc(100vw-2rem))] rounded-xl border border-[var(--line)] bg-[var(--panel)] p-3.5 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-[var(--text-secondary)] shadow-xl"
        >
          {title && (
            <div className="mb-1.5 flex items-center gap-1.5 text-[12.5px] font-bold text-[var(--text)]">
              <Info className="h-3.5 w-3.5 text-[var(--primary)]" />
              {title}
            </div>
          )}
          {children}
        </div>
      )}
    </span>
  );
}
