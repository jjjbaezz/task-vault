import { useCallback, useEffect, useState } from "react";
import {
  AlarmClock,
  BellRing,
  Check,
  MonitorSmartphone,
  Pencil,
  Plus,
  Power,
  Send,
  Trash2,
  X
} from "lucide-react";
import type { NotificationSettings, NotificationStatus, Reminder, ReminderInput, ToastItem } from "../types";
import { api } from "../lib/api";
import { cn, todayString } from "../lib/utils";
import {
  hintClass,
  inputClass,
  labelClass,
  NumberField,
  primaryButton,
  secondaryButton,
  Section,
  TimeField,
  Toggle
} from "./settings-ui";

type Notify = (message: string, variant?: ToastItem["variant"]) => void;

const PLATFORM_LABELS: Record<string, string> = { win32: "Windows", darwin: "macOS", linux: "Linux" };

function browserPermission(): NotificationPermission | "unsupported" {
  return typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported";
}

function formatDateTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);
  const time = date.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  if (date.toDateString() === today.toDateString()) return `hoy ${time}`;
  if (date.toDateString() === tomorrow.toDateString()) return `mañana ${time}`;
  return `${date.toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" })} ${time}`;
}

// ---------- Ajustes de notificaciones (forman parte del borrador de Configuración) ----------

export function NotificationSettingsSection({
  value,
  onChange,
  onNotify
}: {
  value: NotificationSettings;
  onChange: (next: NotificationSettings) => void;
  onNotify: Notify;
}) {
  const [status, setStatus] = useState<NotificationStatus | null>(null);
  const [permission, setPermission] = useState(browserPermission);
  const [testing, setTesting] = useState<"app" | "native" | null>(null);
  const [autostartBusy, setAutostartBusy] = useState(false);

  const loadStatus = useCallback(() => {
    api
      .getNotificationStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  type Group = "quietHours" | "jira" | "tasks";
  const set = <K extends Group>(key: K, patch: Partial<NotificationSettings[K]>) => {
    onChange({ ...value, [key]: { ...value[key], ...patch } });
  };

  const requestPermission = async () => {
    if (permission === "unsupported") return;
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result === "granted") onNotify("Avisos del navegador activados", "success");
    else if (result === "denied") onNotify("El navegador bloqueó los avisos. Puedes permitirlos desde el candado de la barra de direcciones.", "error");
  };

  const sendTest = async (channel: "app" | "native") => {
    setTesting(channel);
    try {
      const result = await api.testNotification(channel);
      if (!result.ok) throw new Error(result.error || "No se pudo mostrar");
      if (channel === "native") onNotify("Notificación del sistema enviada", "success");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "No se pudo enviar la prueba", "error");
    } finally {
      setTesting(null);
    }
  };

  const toggleAutostart = async (enabled: boolean) => {
    setAutostartBusy(true);
    try {
      const result = await api.setAutostart(enabled);
      setStatus((prev) => (prev ? { ...prev, autostart: result } : prev));
      onNotify(
        enabled ? "Task Vault arrancará al iniciar sesión en el equipo" : "Ya no arrancará con el sistema",
        "success"
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "No se pudo cambiar", "error");
    } finally {
      setAutostartBusy(false);
    }
  };

  const platformLabel = status ? PLATFORM_LABELS[status.platform] || status.platform : "";

  return (
    <Section
      id="settings-notifications"
      icon={<BellRing className="h-4 w-4" />}
      title="Notificaciones"
      description="Qué te avisa la app y cómo. Todo aviso queda además en la campanita de la barra superior."
    >
      <div className="grid gap-6">
        {/* Cómo llegan */}
        <div className="grid gap-3">
          <h3 className={labelClass}>Cómo te llegan</h3>
          <div className="grid gap-3 rounded-xl border border-[var(--line)] p-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-[var(--text)]">Avisos del navegador</div>
                <p className={cn(hintClass, "mt-0.5")}>
                  Con la app abierta (aunque esté en otra pestaña). Al hacer clic te lleva a la historia o tarea.
                </p>
              </div>
              {permission === "granted" ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                  <Check className="h-3.5 w-3.5" />
                  Permitidos
                </span>
              ) : permission === "unsupported" ? (
                <span className={hintClass}>No disponible en este navegador</span>
              ) : (
                <button type="button" onClick={requestPermission} className={primaryButton}>
                  {permission === "denied" ? "Bloqueados · reintentar" : "Permitir avisos"}
                </button>
              )}
            </div>
            <div className="border-t border-[var(--line)] pt-3">
              <Toggle
                id="notif-native"
                label={`Notificación del sistema${platformLabel ? ` (${platformLabel})` : ""}`}
                description={
                  status?.platform === "darwin"
                    ? "Cuando no tienes la app abierta. En macOS, al hacer clic no se abre la app: el aviso queda en la campanita."
                    : "Cuando no tienes la app abierta. Al hacer clic se abre la app."
                }
                checked={value.native}
                disabled={status ? !status.nativeSupported : false}
                onChange={(checked) => onChange({ ...value, native: checked })}
              />
            </div>
            <div className="flex flex-wrap gap-2 border-t border-[var(--line)] pt-3">
              <button type="button" onClick={() => sendTest("app")} disabled={testing !== null} className={secondaryButton}>
                <Send className="h-3.5 w-3.5" />
                {testing === "app" ? "Enviando…" : "Probar aviso"}
              </button>
              <button
                type="button"
                onClick={() => sendTest("native")}
                disabled={testing !== null || (status ? !status.nativeSupported : false)}
                className={secondaryButton}
              >
                <MonitorSmartphone className="h-3.5 w-3.5" />
                {testing === "native" ? "Enviando…" : "Probar notificación del sistema"}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--line)] p-3.5">
            <Toggle
              id="notif-autostart"
              label="Iniciar con el sistema"
              description="Arranca el servidor en segundo plano al iniciar sesión, sin ventanas, para que los avisos lleguen aunque no hayas abierto la app. Se aplica de inmediato."
              checked={Boolean(status?.autostart.enabled)}
              disabled={!status?.autostart.supported || autostartBusy}
              onChange={toggleAutostart}
            />
            {status?.autostart.enabled && status.autostart.path && (
              <p className={cn(hintClass, "mt-2 flex items-center gap-1.5 break-all")}>
                <Power className="h-3 w-3 shrink-0" />
                {status.autostart.path}
              </p>
            )}
          </div>
        </div>

        {/* Jira */}
        <div className="grid gap-3">
          <h3 className={labelClass}>Jira</h3>
          <div className="grid gap-3 rounded-xl border border-[var(--line)] p-3.5">
            <Toggle
              id="notif-jira"
              label="Avisos de Jira"
              description={
                status && !status.jira.configured
                  ? "Configura la conexión con Jira para activarlos."
                  : "Revisa tus historias cada pocos minutos. La primera vez solo marca el punto de partida: no avisa de lo anterior."
              }
              checked={value.jira.enabled}
              onChange={(checked) => set("jira", { enabled: checked })}
            />
            <div className="grid gap-3 border-t border-[var(--line)] pt-3 pl-1">
              <Toggle
                id="notif-jira-returned"
                label="Te devuelven una historia"
                description="Alguien la regresó de QA o Hecho a desarrollo."
                checked={value.jira.returned}
                disabled={!value.jira.enabled}
                onChange={(checked) => set("jira", { returned: checked })}
              />
              <Toggle
                id="notif-jira-comments"
                label="Comentarios en tus historias"
                description="De otras personas. Si te mencionan, el aviso lo indica."
                checked={value.jira.comments}
                disabled={!value.jira.enabled}
                onChange={(checked) => set("jira", { comments: checked })}
              />
              <NumberField
                id="notif-jira-poll"
                label="Revisar cada (minutos)"
                hint="Menos minutos = avisos más rápidos"
                value={value.jira.pollMinutes}
                min={1}
                max={60}
                disabled={!value.jira.enabled}
                onChange={(minutes) => set("jira", { pollMinutes: minutes })}
              />
              {status?.jira.configured && value.jira.enabled && (
                <p className={cn(hintClass, status.jira.lastError && "text-red-500")}>
                  {status.jira.lastError
                    ? `Última revisión con error: ${status.jira.lastError}`
                    : status.jira.lastCheckedAt
                      ? `Última revisión: ${formatDateTime(status.jira.lastCheckedAt)}`
                      : "Todavía no ha revisado Jira."}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Tareas */}
        <div className="grid gap-3">
          <h3 className={labelClass}>Tareas por vencer</h3>
          <div className="grid gap-3 rounded-xl border border-[var(--line)] p-3.5">
            <Toggle
              id="notif-tasks"
              label="Avisar de tareas pendientes con fecha"
              description="Un aviso por tarea a la hora indicada. Las tareas hechas no avisan."
              checked={value.tasks.enabled}
              onChange={(checked) => set("tasks", { enabled: checked })}
            />
            <div className="grid gap-4 border-t border-[var(--line)] pt-3 sm:grid-cols-2">
              <TimeField
                id="notif-tasks-time"
                label="Hora del aviso"
                value={value.tasks.time}
                disabled={!value.tasks.enabled}
                onChange={(time) => set("tasks", { time })}
              />
              <NumberField
                id="notif-tasks-lead"
                label="Avisar con antelación (días)"
                hint="0 = solo el mismo día"
                value={value.tasks.leadDays}
                min={0}
                max={7}
                disabled={!value.tasks.enabled}
                onChange={(leadDays) => set("tasks", { leadDays })}
              />
            </div>
            <Toggle
              id="notif-tasks-overdue"
              label="Recordar cada día las atrasadas"
              checked={value.tasks.overdue}
              disabled={!value.tasks.enabled}
              onChange={(checked) => set("tasks", { overdue: checked })}
            />
          </div>
        </div>

        {/* Silencio */}
        <div className="grid gap-3">
          <h3 className={labelClass}>Horario de silencio</h3>
          <div className="grid gap-3 rounded-xl border border-[var(--line)] p-3.5">
            <Toggle
              id="notif-quiet"
              label="No avisar fuera de horario"
              description="Los avisos de Jira y de tareas de ese horario esperan en la campanita sin sonar. Tus recordatorios suenan siempre: los programaste tú."
              checked={value.quietHours.enabled}
              onChange={(checked) => set("quietHours", { enabled: checked })}
            />
            <div className="grid gap-4 border-t border-[var(--line)] pt-3 sm:grid-cols-2">
              <TimeField
                id="notif-quiet-start"
                label="Desde"
                value={value.quietHours.start}
                disabled={!value.quietHours.enabled}
                onChange={(start) => set("quietHours", { start })}
              />
              <TimeField
                id="notif-quiet-end"
                label="Hasta"
                value={value.quietHours.end}
                disabled={!value.quietHours.enabled}
                onChange={(end) => set("quietHours", { end })}
              />
            </div>
            <Toggle
              id="notif-quiet-weekends"
              label="Silencio todo el fin de semana"
              checked={value.quietHours.weekends}
              disabled={!value.quietHours.enabled}
              onChange={(checked) => set("quietHours", { weekends: checked })}
            />
          </div>
        </div>
      </div>
    </Section>
  );
}

// ---------- Recordatorios propios (se guardan al momento) ----------

// Lunes primero; el valor es el de getDay() (0 = domingo).
const WEEK = [
  { value: 1, short: "L", long: "lunes" },
  { value: 2, short: "M", long: "martes" },
  { value: 3, short: "X", long: "miércoles" },
  { value: 4, short: "J", long: "jueves" },
  { value: 5, short: "V", long: "viernes" },
  { value: 6, short: "S", long: "sábado" },
  { value: 0, short: "D", long: "domingo" }
];

type RepeatMode = "once" | "daily" | "weekdays" | "custom";

function repeatModeOf(days: number[]): RepeatMode {
  if (!days.length) return "once";
  const key = [...days].sort().join(",");
  if (key === "0,1,2,3,4,5,6") return "daily";
  if (key === "1,2,3,4,5") return "weekdays";
  return "custom";
}

function scheduleLabel(reminder: Pick<Reminder, "days" | "date" | "time">): string {
  const mode = repeatModeOf(reminder.days);
  if (mode === "once") {
    const date = reminder.date
      ? new Date(`${reminder.date}T00:00:00`).toLocaleDateString("es-ES", { day: "numeric", month: "short" })
      : "";
    return `Una vez · ${date} · ${reminder.time}`;
  }
  if (mode === "daily") return `Todos los días · ${reminder.time}`;
  if (mode === "weekdays") return `Lunes a viernes · ${reminder.time}`;
  const names = WEEK.filter((day) => reminder.days.includes(day.value)).map((day) => day.short);
  return `${names.join(" ")} · ${reminder.time}`;
}

const EMPTY_FORM: ReminderInput = {
  title: "",
  notes: "",
  time: "09:00",
  days: [1, 2, 3, 4, 5],
  date: null,
  enabled: true
};

function ReminderForm({
  initial,
  saving,
  onSave,
  onCancel
}: {
  initial: ReminderInput;
  saving: boolean;
  onSave: (input: ReminderInput) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<ReminderInput>(initial);
  const [mode, setMode] = useState<RepeatMode>(repeatModeOf(initial.days));

  const changeMode = (next: RepeatMode) => {
    setMode(next);
    setForm((prev) => ({
      ...prev,
      days:
        next === "once" ? [] : next === "daily" ? [0, 1, 2, 3, 4, 5, 6] : next === "weekdays" ? [1, 2, 3, 4, 5] : prev.days.length ? prev.days : [1],
      date: next === "once" ? prev.date || todayString() : null
    }));
  };

  const toggleDay = (day: number) => {
    setForm((prev) => {
      const days = prev.days.includes(day) ? prev.days.filter((d) => d !== day) : [...prev.days, day];
      return { ...prev, days };
    });
  };

  const canSave = form.title.trim() && form.time && (mode === "once" ? Boolean(form.date) : form.days.length > 0);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave) onSave({ ...form, title: form.title.trim() });
      }}
      className="grid gap-3 rounded-xl border border-[var(--primary-border)] bg-[var(--panel-soft)] p-3.5"
    >
      <div className="grid gap-1.5">
        <label htmlFor="reminder-title" className={labelClass}>
          Qué te recuerdo
        </label>
        <input
          id="reminder-title"
          autoFocus
          value={form.title}
          maxLength={200}
          onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
          placeholder="Ej.: Daily, cargar horas, revisar PRs…"
          className={inputClass}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
        <TimeField id="reminder-time" label="Hora" value={form.time} onChange={(time) => setForm((prev) => ({ ...prev, time }))} />
        <div className="grid gap-1.5">
          <label htmlFor="reminder-repeat" className={labelClass}>
            Repetir
          </label>
          <select
            id="reminder-repeat"
            value={mode}
            onChange={(e) => changeMode(e.target.value as RepeatMode)}
            className={inputClass}
          >
            <option value="once">Una sola vez</option>
            <option value="weekdays">Lunes a viernes</option>
            <option value="daily">Todos los días</option>
            <option value="custom">Días específicos</option>
          </select>
        </div>
      </div>
      {mode === "once" && (
        <div className="grid max-w-[200px] gap-1.5">
          <label htmlFor="reminder-date" className={labelClass}>
            Fecha
          </label>
          <input
            id="reminder-date"
            type="date"
            min={todayString()}
            value={form.date || ""}
            onChange={(e) => setForm((prev) => ({ ...prev, date: e.target.value || null }))}
            className={inputClass}
          />
        </div>
      )}
      {mode === "custom" && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Días de la semana">
          {WEEK.map((day) => {
            const active = form.days.includes(day.value);
            return (
              <button
                key={day.value}
                type="button"
                aria-pressed={active}
                title={day.long}
                onClick={() => toggleDay(day.value)}
                className={cn(
                  "h-8 w-8 rounded-lg border text-xs font-bold transition",
                  active
                    ? "border-[var(--primary)] bg-[var(--primary)] text-white"
                    : "border-[var(--line-strong)] text-[var(--muted)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                )}
              >
                {day.short}
              </button>
            );
          })}
        </div>
      )}
      <div className="grid gap-1.5">
        <label htmlFor="reminder-notes" className={labelClass}>
          Nota (opcional)
        </label>
        <input
          id="reminder-notes"
          value={form.notes}
          maxLength={2000}
          onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
          placeholder="Se muestra en el aviso"
          className={inputClass}
        />
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={secondaryButton}>
          <X className="h-3.5 w-3.5" />
          Cancelar
        </button>
        <button type="submit" disabled={!canSave || saving} className={primaryButton}>
          <Check className="h-3.5 w-3.5" />
          {saving ? "Guardando…" : "Guardar recordatorio"}
        </button>
      </div>
    </form>
  );
}

export function RemindersSection({ onNotify }: { onNotify: Notify }) {
  const [reminders, setReminders] = useState<Reminder[] | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    api
      .getReminders()
      .then((res) => setReminders(res.reminders))
      .catch((err) => {
        setReminders([]);
        onNotify(err instanceof Error ? err.message : "No se pudieron cargar los recordatorios", "error");
      });
  }, [onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async (input: ReminderInput) => {
    setSaving(true);
    try {
      if (editing === "new") {
        await api.createReminder(input);
        onNotify("Recordatorio creado", "success");
      } else if (editing) {
        await api.updateReminder(editing, input);
        onNotify("Recordatorio actualizado", "success");
      }
      setEditing(null);
      load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "No se pudo guardar", "error");
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (reminder: Reminder) => {
    try {
      await api.updateReminder(reminder.id, { enabled: !reminder.enabled });
      load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "No se pudo cambiar", "error");
    }
  };

  const remove = async (reminder: Reminder) => {
    if (!window.confirm(`¿Eliminar el recordatorio «${reminder.title}»?`)) return;
    try {
      await api.deleteReminder(reminder.id);
      onNotify("Recordatorio eliminado", "success");
      load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "No se pudo eliminar", "error");
    }
  };

  return (
    <Section
      id="settings-reminders"
      icon={<AlarmClock className="h-4 w-4" />}
      title="Recordatorios"
      description="Avisos que programas tú: una vez o repetidos. Se guardan al momento y suenan aunque estés en horario de silencio."
      actions={
        editing === null && (
          <button type="button" onClick={() => setEditing("new")} className={primaryButton}>
            <Plus className="h-3.5 w-3.5" />
            Nuevo
          </button>
        )
      }
    >
      <div className="grid gap-2">
        {editing === "new" && (
          <ReminderForm initial={EMPTY_FORM} saving={saving} onSave={save} onCancel={() => setEditing(null)} />
        )}
        {reminders === null ? (
          <div className="h-16 animate-pulse rounded-xl bg-[var(--panel-soft)]" />
        ) : reminders.length === 0 && editing !== "new" ? (
          <p className={hintClass}>
            Aún no tienes recordatorios. Ejemplos: «Daily» de lunes a viernes a las 9:25, «Cargar horas» los viernes.
          </p>
        ) : (
          reminders.map((reminder) =>
            editing === reminder.id ? (
              <ReminderForm
                key={reminder.id}
                initial={{
                  title: reminder.title,
                  notes: reminder.notes,
                  time: reminder.time,
                  days: reminder.days,
                  date: reminder.date,
                  enabled: reminder.enabled
                }}
                saving={saving}
                onSave={save}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <div
                key={reminder.id}
                className={cn(
                  "flex items-center gap-3 rounded-xl border border-[var(--line)] px-3.5 py-2.5",
                  !reminder.enabled && "opacity-60"
                )}
              >
                <AlarmClock className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold text-[var(--text)]">{reminder.title}</div>
                  <div className="truncate text-[11.5px] text-[var(--muted)]">
                    {scheduleLabel(reminder)}
                    {reminder.enabled
                      ? reminder.nextAt
                        ? ` · Próximo: ${formatDateTime(reminder.nextAt)}`
                        : " · Ya sonó"
                      : " · Pausado"}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={reminder.enabled}
                  aria-label={reminder.enabled ? "Pausar recordatorio" : "Activar recordatorio"}
                  title={reminder.enabled ? "Pausar" : "Activar"}
                  onClick={() => toggle(reminder)}
                  className={cn(
                    "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition",
                    reminder.enabled
                      ? "border-[var(--primary)] bg-[var(--primary)]"
                      : "border-[var(--line-strong)] bg-[var(--panel-soft)]"
                  )}
                >
                  <span
                    className={cn(
                      "inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform",
                      reminder.enabled ? "translate-x-[18px]" : "translate-x-[2px]"
                    )}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(reminder.id)}
                  disabled={editing !== null}
                  aria-label={`Editar ${reminder.title}`}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--panel-soft)] hover:text-[var(--text)] disabled:opacity-40"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => remove(reminder)}
                  aria-label={`Eliminar ${reminder.title}`}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-red-500/10 hover:text-red-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )
          )
        )}
      </div>
    </Section>
  );
}
