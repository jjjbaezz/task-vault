import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlarmClock,
  AtSign,
  Bell,
  BellRing,
  CalendarClock,
  CalendarX2,
  CheckCheck,
  Clock,
  MessageSquare,
  MoonStar,
  RotateCcw,
  Settings,
  Trash2
} from "lucide-react";
import type { AppNotification, NotificationType } from "../types";
import { cn } from "../lib/utils";

interface NotificationBellProps {
  items: AppNotification[];
  unread: number;
  permission: NotificationPermission | "unsupported";
  onRequestPermission: () => void;
  onOpen: (notification: AppNotification) => void;
  onMarkAllRead: () => void;
  onClear: () => void;
  onSnooze: (notification: AppNotification, minutes: number) => void;
  onManage: () => void;
}

const TYPE_META: Record<NotificationType, { icon: ReactNode; tone: string }> = {
  "jira-returned": {
    icon: <RotateCcw className="h-3.5 w-3.5" />,
    tone: "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400"
  },
  "jira-comment": {
    icon: <MessageSquare className="h-3.5 w-3.5" />,
    tone: "border-[var(--primary-border)] bg-[var(--primary-soft)] text-[var(--primary)]"
  },
  "jira-mention": {
    icon: <AtSign className="h-3.5 w-3.5" />,
    tone: "border-indigo-500/35 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300"
  },
  "task-due": {
    icon: <CalendarClock className="h-3.5 w-3.5" />,
    tone: "border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300"
  },
  "task-overdue": {
    icon: <CalendarX2 className="h-3.5 w-3.5" />,
    tone: "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400"
  },
  reminder: {
    icon: <AlarmClock className="h-3.5 w-3.5" />,
    tone: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
  },
  test: {
    icon: <Bell className="h-3.5 w-3.5" />,
    tone: "border-[var(--line)] bg-[var(--panel-soft)] text-[var(--muted)]"
  }
};

const SNOOZABLE: NotificationType[] = ["reminder", "task-due", "task-overdue"];

function minutesUntilTomorrowAt(hour: number): number {
  const now = new Date();
  const target = new Date(now);
  target.setDate(now.getDate() + 1);
  target.setHours(hour, 0, 0, 0);
  return Math.max(1, Math.round((target.getTime() - now.getTime()) / 60000));
}

function relativeTime(value: string): string {
  const diffMin = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (diffMin < 1) return "ahora";
  if (diffMin < 60) return `hace ${diffMin} min`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `hace ${diffHours} h`;
  const date = new Date(value);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "ayer";
  return date.toLocaleDateString("es-ES", { day: "numeric", month: "short" });
}

export function NotificationBell({
  items,
  unread,
  permission,
  onRequestPermission,
  onOpen,
  onMarkAllRead,
  onClear,
  onSnooze,
  onManage
}: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const [snoozeFor, setSnoozeFor] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) {
      setSnoozeFor(null);
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const snoozeOptions = [
    { label: "15 min", minutes: 15 },
    { label: "1 hora", minutes: 60 },
    { label: "Mañana 9:00", minutes: minutesUntilTomorrowAt(9) }
  ];

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        title="Notificaciones"
        aria-label={unread ? `Notificaciones: ${unread} sin leer` : "Notificaciones"}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(
          "relative flex h-8 w-8 items-center justify-center rounded-lg transition hover:bg-[var(--panel-soft)] hover:text-[var(--text)]",
          open ? "text-[var(--primary)]" : "text-[var(--muted)]"
        )}
      >
        {unread ? <BellRing className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9.5px] font-bold leading-none text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notificaciones"
          className="absolute right-0 top-10 z-50 flex max-h-[min(560px,calc(100vh-80px))] w-[380px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-2xl border border-[var(--line-strong)] bg-[var(--panel)] shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3">
            <div className="text-[13.5px] font-bold text-[var(--text)]">
              Notificaciones
              {unread > 0 && <span className="ml-1.5 text-xs font-semibold text-[var(--muted)]">{unread} sin leer</span>}
            </div>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={onMarkAllRead}
                disabled={!unread}
                title="Marcar todo como leído"
                aria-label="Marcar todo como leído"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--panel-soft)] hover:text-[var(--text)] disabled:opacity-40"
              >
                <CheckCheck className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm("¿Borrar todas las notificaciones?")) onClear();
                }}
                disabled={!items.length}
                title="Borrar todas"
                aria-label="Borrar todas las notificaciones"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-red-500/10 hover:text-red-500 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onManage();
                }}
                title="Configurar avisos y recordatorios"
                aria-label="Configurar avisos y recordatorios"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
              >
                <Settings className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {permission === "default" && (
            <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--primary-soft)] px-4 py-2.5">
              <span className="text-[11.5px] text-[var(--text-secondary)]">
                Permite los avisos del navegador para enterarte aunque estés en otra pestaña.
              </span>
              <button
                type="button"
                onClick={onRequestPermission}
                className="shrink-0 rounded-lg bg-[var(--primary)] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:brightness-110"
              >
                Permitir
              </button>
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto">
            {items.length === 0 ? (
              <div className="flex flex-col items-center gap-1.5 px-6 py-10 text-center">
                <Bell className="h-6 w-6 text-[var(--muted)]" />
                <div className="text-[13px] font-semibold text-[var(--text)]">Sin notificaciones</div>
                <p className="text-xs text-[var(--muted)]">
                  Aquí verás historias devueltas, comentarios en Jira, tareas por vencer y tus recordatorios.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--line)]">
                {items.map((item) => {
                  const meta = TYPE_META[item.type] || TYPE_META.test;
                  const isUnread = !item.readAt;
                  return (
                    <li key={item.id} className={cn("group relative", isUnread && "bg-[var(--primary-soft)]/40")}>
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          onOpen(item);
                        }}
                        className="flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-[var(--card-hover)]"
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border",
                            meta.tone
                          )}
                        >
                          {meta.icon}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span
                            className={cn(
                              "line-clamp-2 text-[13px] leading-snug text-[var(--text)]",
                              isUnread ? "font-semibold" : "font-medium"
                            )}
                          >
                            {item.title}
                          </span>
                          {item.body && (
                            <span className="mt-0.5 line-clamp-2 block text-xs leading-snug text-[var(--muted)]">
                              {item.body}
                            </span>
                          )}
                          <span className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--muted)]">
                            {relativeTime(item.createdAt)}
                            {item.silent && (
                              <span className="inline-flex items-center gap-0.5" title="Llegó en horario de silencio">
                                <MoonStar className="h-3 w-3" />
                                silenciada
                              </span>
                            )}
                          </span>
                        </span>
                        {isUnread && (
                          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--primary)]" aria-label="Sin leer" />
                        )}
                      </button>

                      {SNOOZABLE.includes(item.type) && (
                        <div className="px-4 pb-2.5 pl-14">
                          {snoozeFor === item.id ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] text-[var(--muted)]">Recordar en:</span>
                              {snoozeOptions.map((option) => (
                                <button
                                  key={option.label}
                                  type="button"
                                  onClick={() => {
                                    setSnoozeFor(null);
                                    onSnooze(item, option.minutes);
                                  }}
                                  className="rounded-md border border-[var(--line-strong)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text)] transition hover:border-[var(--primary)] hover:text-[var(--primary)]"
                                >
                                  {option.label}
                                </button>
                              ))}
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setSnoozeFor(item.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--muted)] transition hover:text-[var(--primary)]"
                            >
                              <Clock className="h-3 w-3" />
                              Posponer
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
