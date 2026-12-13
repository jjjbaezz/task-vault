import { useEffect, useRef, useState } from "react";
import { Bell, BellPlus, Check, Loader2, Lock, Trash2, X } from "lucide-react";
import type { JiraIssue, JiraPrivateNote, Reminder, ReminderInput } from "../types";
import { cn, toIsoDate } from "../lib/utils";

interface JiraPrivateNotesProps {
  issue: JiraIssue;
  note: JiraPrivateNote | null;
  reminders: Reminder[];
  onSaveNote: (key: string, content: string) => Promise<void>;
  onCreateReminder: (payload: ReminderInput) => Promise<void>;
  onDeleteReminder: (id: string) => Promise<void>;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatTimeHHMM(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function computePreset(kind: "in2h" | "tomorrow9" | "monday9"): { date: string; time: string } {
  const now = new Date();
  if (kind === "in2h") {
    const target = new Date(now.getTime() + 2 * 60 * 60 * 1000);
    return { date: toIsoDate(target), time: formatTimeHHMM(target) };
  }
  if (kind === "tomorrow9") {
    const target = new Date(now);
    target.setDate(target.getDate() + 1);
    return { date: toIsoDate(target), time: "09:00" };
  }
  // Próximo lunes 09:00
  const target = new Date(now);
  const dow = target.getDay();
  const daysUntilMonday = dow === 1 ? 7 : (8 - dow) % 7;
  target.setDate(target.getDate() + daysUntilMonday);
  return { date: toIsoDate(target), time: "09:00" };
}

function formatReminderWhen(reminder: Reminder): string {
  if (reminder.nextAt) {
    const d = new Date(reminder.nextAt);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleString("es-ES", {
        weekday: "short",
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit"
      });
    }
  }
  return [reminder.date, reminder.time].filter(Boolean).join(" · ");
}

export function JiraPrivateNotes({
  issue,
  note,
  reminders,
  onSaveNote,
  onCreateReminder,
  onDeleteReminder
}: JiraPrivateNotesProps) {
  const savedContent = note?.content || "";
  const [draft, setDraft] = useState(savedContent);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const saveTimerRef = useRef<number | undefined>(undefined);
  const savedTimerRef = useRef<number | undefined>(undefined);
  const lastCommittedRef = useRef(savedContent);

  // Follow-up reminder inline composer
  const [reminderOpen, setReminderOpen] = useState(false);
  const [reminderNote, setReminderNote] = useState("");
  const [reminderDate, setReminderDate] = useState(() => computePreset("tomorrow9").date);
  const [reminderTime, setReminderTime] = useState(() => computePreset("tomorrow9").time);
  const [reminderSaving, setReminderSaving] = useState(false);

  // Sync draft when switching issue or when external data reloads
  useEffect(() => {
    window.clearTimeout(saveTimerRef.current);
    setDraft(savedContent);
    lastCommittedRef.current = savedContent;
    setJustSaved(false);
    setReminderOpen(false);
    setReminderNote("");
  }, [issue.key, savedContent]);

  useEffect(() => {
    return () => {
      window.clearTimeout(saveTimerRef.current);
      window.clearTimeout(savedTimerRef.current);
    };
  }, []);

  const commitSave = async (nextContent: string) => {
    window.clearTimeout(saveTimerRef.current);
    if (nextContent === lastCommittedRef.current) return;
    setSaving(true);
    try {
      await onSaveNote(issue.key, nextContent);
      lastCommittedRef.current = nextContent;
      setJustSaved(true);
      window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => setJustSaved(false), 1800);
    } finally {
      setSaving(false);
    }
  };

  const handleDraftChange = (nextValue: string) => {
    setDraft(nextValue);
    setJustSaved(false);
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void commitSave(nextValue);
    }, 700);
  };

  const dirty = draft !== lastCommittedRef.current;

  const openReminderForm = () => {
    const preset = computePreset("tomorrow9");
    setReminderDate(preset.date);
    setReminderTime(preset.time);
    // Sugiere la primera línea de la nota privada como texto del seguimiento si existe.
    const firstLine = draft
      .split("\n")
      .map((line) => line.trim())
      .find(Boolean);
    setReminderNote(firstLine ? firstLine.slice(0, 140) : "");
    setReminderOpen(true);
  };

  const applyPreset = (kind: "in2h" | "tomorrow9" | "monday9") => {
    const preset = computePreset(kind);
    setReminderDate(preset.date);
    setReminderTime(preset.time);
  };

  const handleSubmitReminder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (reminderSaving || !reminderDate || !reminderTime) return;
    setReminderSaving(true);
    try {
      const detail = reminderNote.trim();
      await onCreateReminder({
        title: detail ? `${issue.key} · ${detail}`.slice(0, 200) : `Seguimiento · ${issue.key}`,
        notes: issue.summary,
        date: reminderDate,
        time: reminderTime,
        days: [],
        enabled: true,
        jiraIssueKey: issue.key
      });
      setReminderOpen(false);
      setReminderNote("");
    } finally {
      setReminderSaving(false);
    }
  };

  const activeReminders = reminders.filter((item) => item.enabled);

  return (
    <div className="grid gap-2.5 rounded-xl border border-indigo-500/25 bg-indigo-500/[0.04] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Lock className="h-3.5 w-3.5 text-indigo-500" />
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text)]">
            Notas privadas
          </span>
          <span className="rounded-full border border-indigo-500/25 bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-300">
            Solo local
          </span>
        </div>

        <div className="flex items-center gap-2 text-[11px]">
          {saving ? (
            <span className="inline-flex items-center gap-1 text-[var(--muted)]">
              <Loader2 className="h-3 w-3 animate-spin" />
              Guardando…
            </span>
          ) : dirty ? (
            <button
              type="button"
              onClick={() => void commitSave(draft)}
              className="font-semibold text-[var(--primary)] hover:underline"
            >
              Guardar
            </button>
          ) : justSaved ? (
            <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
              <Check className="h-3 w-3" />
              Guardado
            </span>
          ) : null}

          <button
            type="button"
            onClick={() => (reminderOpen ? setReminderOpen(false) : openReminderForm())}
            className={cn(
              "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition",
              reminderOpen
                ? "border-[var(--primary-border)] bg-[var(--primary-soft)] text-[var(--primary)]"
                : "border-[var(--line-strong)] bg-[var(--panel)] text-[var(--text-secondary)] hover:border-[var(--primary-border)] hover:text-[var(--primary)]"
            )}
          >
            <BellPlus className="h-3 w-3" />
            <span>Recordarme</span>
          </button>
        </div>
      </div>

      <textarea
        rows={3}
        value={draft}
        onChange={(event) => handleDraftChange(event.target.value)}
        onBlur={() => void commitSave(draft)}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
            event.preventDefault();
            void commitSave(draft);
          }
        }}
        placeholder="Apuntes privados sobre esta historia (ej. le pedí el endpoint a Carlos, casos borde, pruebas pendientes)… Nunca se sube a Jira."
        className="min-h-[76px] w-full resize-y rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2.5 py-2 text-xs leading-relaxed text-[var(--text)] placeholder:text-[var(--muted)] outline-none transition focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/20"
      />

      {reminderOpen && (
        <form
          onSubmit={handleSubmitReminder}
          className="grid gap-2 rounded-lg border border-[var(--line-strong)] bg-[var(--panel)] p-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-[var(--text)]">
              Programar seguimiento para {issue.key}
            </span>
            <button
              type="button"
              onClick={() => setReminderOpen(false)}
              aria-label="Cerrar recordatorio"
              className="text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["in2h", "En 2 h"],
                ["tomorrow9", "Mañana 9:00"],
                ["monday9", "Lunes 9:00"]
              ] as const
            ).map(([kind, label]) => (
              <button
                key={kind}
                type="button"
                onClick={() => applyPreset(kind)}
                className="rounded-md border border-[var(--line)] bg-[var(--panel-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--primary-border)] hover:text-[var(--primary)]"
              >
                {label}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={reminderNote}
            onChange={(event) => setReminderNote(event.target.value)}
            placeholder="¿Qué quieres recordar? (ej. Revisar respuesta de Carlos)"
            className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-soft)] px-2.5 py-1.5 text-xs text-[var(--text)] placeholder:text-[var(--muted)] outline-none focus:border-[var(--primary)] focus:bg-[var(--panel)]"
          />

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              required
              value={reminderDate}
              onChange={(event) => setReminderDate(event.target.value)}
              className="rounded-lg border border-[var(--line)] bg-[var(--panel-soft)] px-2 py-1 text-xs text-[var(--text)] outline-none focus:border-[var(--primary)]"
            />
            <input
              type="time"
              required
              value={reminderTime}
              onChange={(event) => setReminderTime(event.target.value)}
              className="rounded-lg border border-[var(--line)] bg-[var(--panel-soft)] px-2 py-1 text-xs text-[var(--text)] outline-none focus:border-[var(--primary)]"
            />
            <button
              type="submit"
              disabled={reminderSaving || !reminderDate || !reminderTime}
              className="ml-auto inline-flex items-center gap-1 rounded-lg bg-[var(--primary)] px-2.5 py-1.5 text-[11.5px] font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-50"
            >
              {reminderSaving ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Bell className="h-3 w-3" />
              )}
              <span>Programar</span>
            </button>
          </div>
        </form>
      )}

      {activeReminders.length > 0 && (
        <div className="grid gap-1.5">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--muted)]">
            Seguimientos programados
          </span>
          <ul className="grid gap-1">
            {activeReminders.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2.5 py-1.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 truncate font-medium text-[var(--text)]">
                    <Bell className="h-3 w-3 shrink-0 text-amber-500" />
                    <span className="truncate">{item.title}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                    {formatReminderWhen(item)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void onDeleteReminder(item.id)}
                  title="Eliminar seguimiento"
                  aria-label="Eliminar seguimiento"
                  className="shrink-0 rounded-md p-1 text-[var(--muted)] transition hover:bg-red-500/10 hover:text-red-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
