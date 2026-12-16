import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "../lib/utils";

type CopyKind = "key" | "title" | "both";

const OPTIONS: { kind: CopyKind; label: string; hint: string }[] = [
  { kind: "key", label: "Código", hint: "Copiar el código de la historia" },
  { kind: "title", label: "Título", hint: "Copiar el título" },
  { kind: "both", label: "Ambos", hint: "Copiar código y título" }
];

function textFor(kind: CopyKind, issueKey: string, title: string): string {
  if (kind === "key") return issueKey;
  if (kind === "title") return title;
  return `(${issueKey}): ${title}`;
}

/**
 * Botones pequeños para copiar el código, el título o ambos de una historia de Jira.
 * Detienen la propagación para no abrir la tarjeta que los contiene.
 */
export function CopyActions({
  issueKey,
  title,
  onCopied,
  className
}: {
  issueKey: string;
  title: string;
  onCopied?: (message: string, variant?: "info" | "success" | "error") => void;
  className?: string;
}) {
  const [copied, setCopied] = useState<CopyKind | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async (event: React.MouseEvent, kind: CopyKind) => {
    event.stopPropagation();
    event.preventDefault();
    const text = textFor(kind, issueKey, title);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(null), 1500);
      onCopied?.(kind === "key" ? `Copiado: ${issueKey}` : "Copiado al portapapeles", "success");
    } catch {
      onCopied?.("No se pudo copiar al portapapeles", "error");
    }
  };

  return (
    <span data-no-swipe className={cn("inline-flex items-center gap-1", className)}>
      {OPTIONS.map((option) => {
        const done = copied === option.kind;
        return (
          <button
            key={option.kind}
            type="button"
            title={option.hint}
            aria-label={option.hint}
            onClick={(event) => copy(event, option.kind)}
            onKeyDown={(event) => event.stopPropagation()}
            className={cn(
              "inline-flex h-5 items-center gap-1 rounded-md border px-1.5 text-[10px] font-semibold transition",
              done
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                : "border-[var(--line)] bg-[var(--panel-soft)] text-[var(--muted)] hover:border-[var(--primary-border)] hover:text-[var(--primary)]"
            )}
          >
            {done ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {option.label}
          </button>
        );
      })}
    </span>
  );
}
