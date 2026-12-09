import type { ReactNode } from "react";
import { cn } from "../lib/utils";

// Piezas visuales compartidas por las secciones de Configuración.

export const inputClass =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-soft)] px-3 py-2 text-[13px] text-[var(--text)] placeholder:text-[var(--muted)] transition focus:border-[var(--primary)] focus:bg-[var(--panel)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/25";
export const labelClass = "text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]";
export const hintClass = "text-[11.5px] leading-relaxed text-[var(--muted)]";
export const primaryButton =
  "inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-b from-[var(--primary)] to-[var(--primary-strong)] px-3 text-xs font-semibold text-white shadow-sm transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50";
export const secondaryButton =
  "inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--line-strong)] bg-[var(--panel-soft)] px-3 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--card-hover)] disabled:cursor-not-allowed disabled:opacity-50";

export function Section({
  id,
  icon,
  title,
  description,
  children,
  actions
}: {
  id?: string;
  icon: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-4 rounded-2xl border border-[var(--line)] bg-[var(--panel)] shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--line)] px-5 py-4">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--primary-border)] bg-[var(--primary-soft)] text-[var(--primary)]">
            {icon}
          </div>
          <div className="min-w-0">
            <h2 className="text-[14px] font-bold tracking-tight text-[var(--text)]">{title}</h2>
            <p className={cn(hintClass, "mt-0.5 max-w-2xl")}>{description}</p>
          </div>
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

export function NumberField({
  id,
  label,
  hint,
  value,
  min,
  max,
  disabled,
  onChange
}: {
  id: string;
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input
        id={id}
        type="number"
        min={min}
        max={max}
        disabled={disabled}
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) => onChange(e.target.valueAsNumber)}
        className={cn(inputClass, "max-w-[140px] disabled:opacity-50")}
      />
      <span className={hintClass}>
        {hint} ({min}–{max})
      </span>
    </div>
  );
}

/** Interruptor accesible (role="switch") con etiqueta y descripción opcional. */
export function Toggle({
  id,
  label,
  description,
  checked,
  disabled,
  onChange
}: {
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-4", disabled && "opacity-50")}>
      <div className="min-w-0">
        <label htmlFor={id} className="text-[13px] font-semibold text-[var(--text)]">
          {label}
        </label>
        {description && <p className={cn(hintClass, "mt-0.5")}>{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition disabled:cursor-not-allowed",
          checked
            ? "border-[var(--primary)] bg-[var(--primary)]"
            : "border-[var(--line-strong)] bg-[var(--panel-soft)]"
        )}
      >
        <span
          className={cn(
            "inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform",
            checked ? "translate-x-[18px]" : "translate-x-[2px]"
          )}
        />
      </button>
    </div>
  );
}

export function TimeField({
  id,
  label,
  value,
  disabled,
  onChange
}: {
  id: string;
  label: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input
        id={id}
        type="time"
        value={value}
        disabled={disabled}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        className={cn(inputClass, "max-w-[140px] disabled:opacity-50")}
      />
    </div>
  );
}
