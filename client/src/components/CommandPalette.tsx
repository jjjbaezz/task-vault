import { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  BookOpen,
  CheckSquare,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
  Sunrise,
  Zap
} from "lucide-react";
import type { JiraIssue, Task, VaultEntry } from "../types";
import { cn, VAULT_TYPE_LABELS } from "../lib/utils";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  tasks: Task[];
  vault: VaultEntry[];
  jiraIssues: JiraIssue[];
  theme: "light" | "dark";
  onSelectTask: (id: string) => void;
  onSelectVault: (id: string) => void;
  onSelectJira: (key: string) => void;
  onNewTask: () => void;
  onNewVault: () => void;
  onOpenMetrics: () => void;
  onOpenSettings: () => void;
  onOpenBackups: () => void;
  onOpenMyDay: () => void;
  onToggleTheme: () => void;
}

interface PaletteItem {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  icon: "task" | "jira" | "vault" | "action" | "metrics" | "settings" | "myday" | "theme";
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onClose,
  tasks,
  vault,
  jiraIssues,
  theme,
  onSelectTask,
  onSelectVault,
  onSelectJira,
  onNewTask,
  onNewVault,
  onOpenMetrics,
  onOpenSettings,
  onOpenBackups,
  onOpenMyDay,
  onToggleTheme
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();

    const allQuickActions: PaletteItem[] = [
      {
        id: "act-my-day",
        group: "Acciones rápidas",
        title: "Ir a Mi día",
        subtitle: "Atajo: H · alertas, tareas de hoy, sprint y standup",
        icon: "myday",
        onSelect: () => {
          onOpenMyDay();
          onClose();
        }
      },
      {
        id: "act-new-task",
        group: "Acciones rápidas",
        title: "Crear nueva tarea operativa",
        subtitle: "Atajo: N",
        icon: "action",
        onSelect: () => {
          onNewTask();
          onClose();
        }
      },
      {
        id: "act-new-vault",
        group: "Acciones rápidas",
        title: "Crear nueva entrada en Bóveda",
        subtitle: "Atajo: V",
        icon: "action",
        onSelect: () => {
          onNewVault();
          onClose();
        }
      },
      {
        id: "act-metrics",
        group: "Acciones rápidas",
        title: "Ir a Métricas y Desempeño de Sprint",
        subtitle: "Gráficas de velocidad y KPIs",
        icon: "metrics",
        onSelect: () => {
          onOpenMetrics();
          onClose();
        }
      },
      {
        id: "act-settings",
        group: "Acciones rápidas",
        title: "Abrir configuración",
        subtitle: "Jira, columnas del tablero, métricas y respaldos",
        icon: "settings",
        onSelect: () => {
          onOpenSettings();
          onClose();
        }
      },
      {
        id: "act-export",
        group: "Acciones rápidas",
        title: "Exportar respaldo",
        subtitle: "Descarga tus datos en un archivo JSON",
        icon: "action",
        onSelect: () => {
          window.location.href = "/api/export";
          onClose();
        }
      },
      {
        id: "act-import",
        group: "Acciones rápidas",
        title: "Importar respaldo",
        subtitle: "Configuración → Exportar e importar",
        icon: "action",
        onSelect: () => {
          onOpenBackups();
          onClose();
        }
      },
      {
        id: "act-theme",
        group: "Acciones rápidas",
        title: theme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro",
        icon: "theme",
        onSelect: () => {
          onToggleTheme();
          onClose();
        }
      }
    ];
    const quickActions = allQuickActions.filter(
      (a) => !q || a.title.toLowerCase().includes(q) || (a.subtitle || "").toLowerCase().includes(q)
    );

    const taskItems: PaletteItem[] = tasks
      .filter(
        (t) =>
          !q ||
          `${t.title} ${t.notes} ${t.project} ${t.jiraIssueKey || ""} ${t.tags.join(" ")}`
            .toLowerCase()
            .includes(q)
      )
      .slice(0, q ? 8 : 4)
      .map((t) => ({
        id: `task-${t.id}`,
        group: "Tareas operativas",
        title: t.title,
        subtitle: [t.jiraIssueKey, t.project, t.dueDate || "Sin fecha"].filter(Boolean).join(" · "),
        icon: "task",
        onSelect: () => {
          onSelectTask(t.id);
          onClose();
        }
      }));

    const jiraItems: PaletteItem[] = jiraIssues
      .filter(
        (j) =>
          !q ||
          `${j.key} ${j.summary} ${j.assignee} ${j.status} ${j.issueType}`.toLowerCase().includes(q)
      )
      .slice(0, q ? 8 : 4)
      .map((j) => ({
        id: `jira-${j.key}`,
        group: "Sprint (Jira)",
        title: `${j.key} · ${j.summary}`,
        subtitle: `${j.status} · ${j.assignee}`,
        icon: "jira",
        onSelect: () => {
          onSelectJira(j.key);
          onClose();
        }
      }));

    const vaultItems: PaletteItem[] = vault
      .filter(
        (v) =>
          !q ||
          `${v.title} ${v.content} ${v.type} ${v.tags.join(" ")}`.toLowerCase().includes(q)
      )
      .slice(0, q ? 8 : 4)
      .map((v) => ({
        id: `vault-${v.id}`,
        group: "Bóveda",
        title: v.title,
        subtitle: `${VAULT_TYPE_LABELS[v.type] || v.type}${v.tags.length ? ` · ${v.tags.join(", ")}` : ""}`,
        icon: "vault",
        onSelect: () => {
          onSelectVault(v.id);
          onClose();
        }
      }));

    return [...quickActions, ...taskItems, ...jiraItems, ...vaultItems];
  }, [query, tasks, jiraIssues, vault, theme, onClose, onNewTask, onNewVault, onOpenMetrics, onOpenMyDay, onOpenSettings, onSelectJira, onSelectTask, onSelectVault, onToggleTheme]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((i) => (items.length ? (i + 1) % items.length : 0));
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
      } else if (event.key === "Enter" && items[activeIndex]) {
        event.preventDefault();
        items[activeIndex].onSelect();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, items, activeIndex, onClose]);

  if (!open) return null;

  const renderIcon = (kind: PaletteItem["icon"]) => {
    switch (kind) {
      case "task":
        return <CheckSquare className="h-4 w-4 text-blue-500" />;
      case "jira":
        return <Zap className="h-4 w-4 text-amber-500" />;
      case "vault":
        return <BookOpen className="h-4 w-4 text-emerald-500" />;
      case "metrics":
        return <BarChart3 className="h-4 w-4 text-indigo-500" />;
      case "myday":
        return <Sunrise className="h-4 w-4 text-orange-500" />;
      case "settings":
        return <Settings className="h-4 w-4 text-[var(--muted)]" />;
      case "theme":
        return theme === "dark" ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-indigo-500" />;
      default:
        return <Plus className="h-4 w-4 text-[var(--primary)]" />;
    }
  };

  let lastGroup = "";

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 px-4 pt-[12vh] backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-pop-in w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--line-strong)] bg-[var(--panel)] shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-[var(--line)] px-4 py-3">
          <Search className="h-4 w-4 text-[var(--muted)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar tareas, historias Jira, bóveda o ejecutar acción..."
            className="w-full bg-transparent text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
          />
          <kbd className="rounded-md border border-[var(--line)] bg-[var(--panel-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--muted)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-[56vh] overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-sm text-[var(--muted)]">
              Sin resultados para “{query}”
            </div>
          ) : (
            items.map((item, index) => {
              const showGroup = item.group !== lastGroup;
              lastGroup = item.group;
              const isSelected = index === activeIndex;
              return (
                <div key={item.id}>
                  {showGroup && (
                    <div className="px-2.5 pb-1 pt-2.5 text-[10.5px] font-bold uppercase tracking-wider text-[var(--muted)]">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={item.onSelect}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition",
                      isSelected
                        ? "bg-[var(--primary-soft)] text-[var(--text)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--panel-soft)]"
                    )}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--panel-soft)]">
                      {renderIcon(item.icon)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-semibold text-[var(--text)]">
                        {item.title}
                      </div>
                      {item.subtitle && (
                        <div className="truncate text-[11.5px] text-[var(--muted)]">
                          {item.subtitle}
                        </div>
                      )}
                    </div>
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--line)] bg-[var(--panel-soft)] px-4 py-2 text-[11px] text-[var(--muted)]">
          <span>↑↓ para navegar · Enter para abrir</span>
          <span>⌘K</span>
        </div>
      </div>
    </div>
  );
}
