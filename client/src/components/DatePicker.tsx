import { useEffect, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn, formatDueDateLabel, parseIsoDate, todayString, toIsoDate } from "../lib/utils";

interface DatePickerProps {
  value: string | null;
  onChange: (value: string | null) => void;
}

const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"];

export function DatePicker({ value, onChange }: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState<Date>(
    () => parseIsoDate(value) || new Date()
  );
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setVisibleMonth(parseIsoDate(value) || new Date());
    }
  }, [open, value]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const year = visibleMonth.getFullYear();
  const month = visibleMonth.getMonth();
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = todayString();
  const monthLabel = visibleMonth.toLocaleDateString("es-ES", {
    month: "long",
    year: "numeric"
  });

  return (
    <div ref={rootRef} className="relative">
      <div className="grid grid-cols-[1fr_auto_auto] items-center gap-1.5">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="flex h-9 items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--panel-soft)] px-3 text-left text-[13px] text-[var(--text)] transition hover:border-[var(--line-strong)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/30"
        >
          <span className={cn(!value && "text-[var(--muted)]")}>
            {formatDueDateLabel(value)}
          </span>
          <Calendar className="h-4 w-4 text-[var(--muted)]" />
        </button>

        <button
          type="button"
          onClick={() => {
            onChange(today);
            setOpen(false);
          }}
          className="h-9 rounded-lg border border-[var(--line)] bg-[var(--panel-soft)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--line-strong)] hover:text-[var(--text)]"
          title="Poner fecha de hoy"
        >
          Hoy
        </button>

        <button
          type="button"
          disabled={!value}
          onClick={() => {
            onChange(null);
            setOpen(false);
          }}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--line)] bg-transparent text-[var(--muted)] transition hover:border-[var(--line-strong)] hover:text-[var(--text)] disabled:cursor-not-allowed disabled:opacity-40"
          title="Limpiar fecha"
          aria-label="Limpiar fecha"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {open && (
        <div className="animate-pop-in absolute right-0 top-[calc(100%+6px)] z-50 w-[min(304px,calc(100vw-32px))] rounded-xl border border-[var(--line-strong)] bg-[var(--panel)] p-3 shadow-2xl">
          <div className="mb-2.5 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setVisibleMonth(new Date(year, month - 1, 1))}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--text-secondary)] hover:bg-[var(--panel-soft)]"
              aria-label="Mes anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div className="text-[13px] font-semibold capitalize text-[var(--text)]">
              {monthLabel}
            </div>
            <button
              type="button"
              onClick={() => setVisibleMonth(new Date(year, month + 1, 1))}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--text-secondary)] hover:bg-[var(--panel-soft)]"
              aria-label="Mes siguiente"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="mb-1.5 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[var(--muted)]">
            {WEEKDAYS.map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: firstWeekday }).map((_, idx) => (
              <span key={`empty-${idx}`} className="h-8" />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const dayNum = idx + 1;
              const iso = toIsoDate(new Date(year, month, dayNum));
              const isSelected = value === iso;
              const isToday = iso === today;
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => {
                    onChange(iso);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex h-8 items-center justify-center rounded-lg text-xs font-semibold transition",
                    isSelected
                      ? "bg-[var(--primary)] text-white shadow-sm"
                      : isToday
                        ? "border border-[var(--primary)] text-[var(--primary)] hover:bg-[var(--primary-soft)]"
                        : "text-[var(--text)] hover:bg-[var(--panel-soft)]"
                  )}
                >
                  {dayNum}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
