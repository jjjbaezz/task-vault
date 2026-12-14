import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "../lib/utils";

export interface DropdownOption {
  key: string;
  label: string;
  badge?: string;
}

type OverlayDropdownProps = {
  label: string;
  options: DropdownOption[];
  searchable?: boolean;
  searchPlaceholder?: string;
  highlightActive?: boolean;
  className?: string;
} & (
  | { multiple: true; value: string[]; onChange: (value: string[]) => void }
  | { multiple?: false; value: string; onChange: (value: string) => void }
);

export function OverlayDropdown(props: OverlayDropdownProps) {
  const {
    label,
    options,
    searchable = false,
    searchPlaceholder = "Filtrar...",
    highlightActive = true,
    className
  } = props;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selectedValues = props.multiple ? props.value : [props.value];
  const selectedLabel = props.multiple
    ? options.filter((opt) => selectedValues.includes(opt.key)).map((opt) => opt.label).join(", ") || options[0]?.label
    : (options.find((opt) => opt.key === props.value) || options[0])?.label;
  const isFiltered =
    highlightActive && options[0]?.key === "all" &&
    (props.multiple ? selectedValues.length > 0 : props.value !== "all");

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.badge && opt.badge.toLowerCase().includes(q))
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    if (searchable) {
      window.setTimeout(() => searchRef.current?.focus(), 20);
    }
    const onOutside = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, searchable]);

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          "inline-flex h-8 max-w-[290px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition",
          open || isFiltered
            ? "border-[var(--primary-border)] bg-[var(--primary-soft)] text-[var(--primary)]"
            : "border-[var(--line)] bg-[var(--panel-soft)] text-[var(--text)] hover:border-[var(--line-strong)]"
        )}
      >
        <span className="shrink-0 opacity-75">{label}:</span>
        <span className="truncate font-semibold">{selectedLabel || "—"}</span>
        <ChevronDown
          className={cn("h-3.5 w-3.5 shrink-0 opacity-70 transition-transform", open && "rotate-180")}
        />
      </button>

      {open && (
        <div className="animate-pop-in absolute left-0 top-[calc(100%+6px)] z-50 min-w-[250px] max-w-[min(360px,82vw)] overflow-hidden rounded-xl border border-[var(--line-strong)] bg-[var(--panel)] shadow-2xl">
          {searchable && (
            <div className="flex items-center gap-2 border-b border-[var(--line)] px-2.5 py-2">
              <Search className="h-3.5 w-3.5 text-[var(--muted)]" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full bg-transparent text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
              />
            </div>
          )}
          <div className="max-h-72 overflow-y-auto p-1.5">
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-[var(--muted)]">
                Sin coincidencias
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const active = props.multiple
                  ? opt.key === "all" ? selectedValues.length === 0 : selectedValues.includes(opt.key)
                  : opt.key === props.value;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={props.multiple ? active : undefined}
                    onClick={() => {
                      if (props.multiple) {
                        props.onChange(
                          opt.key === "all" ? [] :
                            active ? props.value.filter((key) => key !== opt.key) : [...props.value, opt.key]
                        );
                      } else {
                        props.onChange(opt.key);
                        setOpen(false);
                      }
                    }}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition",
                      active
                        ? "bg-[var(--primary-soft)] font-semibold text-[var(--primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
                    )}
                  >
                    <span className="truncate">{opt.label}</span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {opt.badge && (
                        <span className="rounded-md border border-[var(--line)] bg-[var(--panel-soft)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--muted)]">
                          {opt.badge}
                        </span>
                      )}
                      {active && <Check className="h-3.5 w-3.5" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
