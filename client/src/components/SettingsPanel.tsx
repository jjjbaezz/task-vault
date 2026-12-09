import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Archive,
  BarChart3,
  CheckCircle2,
  Columns3,
  LayoutDashboard,
  Link2,
  PlugZap,
  RefreshCw,
  Save,
  XCircle
} from "lucide-react";
import type {
  AppSettings,
  BoardColumnInfo,
  JiraConnectionInfo,
  JiraConnectionTestResult,
  JiraStage,
  ToastItem,
  ViewKey
} from "../types";
import { api } from "../lib/api";
import { cn } from "../lib/utils";

interface SettingsPanelProps {
  onNotify: (message: string, variant?: ToastItem["variant"]) => void;
  /** Se llama tras guardar, para que la app recargue lo que dependa de la configuración. */
  onSettingsSaved: (settings: AppSettings) => void;
  onJiraConnectionSaved: () => void;
}

const STAGE_LABELS: Record<JiraStage, string> = {
  todo: "Por hacer",
  dev: "En desarrollo",
  blocked: "Bloqueado / en espera",
  qa: "QA / revisión",
  done: "Hecho"
};

const STAGE_ORDER: JiraStage[] = ["todo", "dev", "blocked", "qa", "done"];

const DEFAULT_VIEW_OPTIONS: Array<{ value: ViewKey; label: string }> = [
  { value: "tasks:operational-today", label: "Operativas · Hoy" },
  { value: "tasks:operational-overdue", label: "Operativas · Atrasadas" },
  { value: "tasks:operational-priority", label: "Operativas · Por prioridad" },
  { value: "tasks:operational-all", label: "Operativas · Todas" },
  { value: "tasks:operational-done", label: "Operativas · Hechas" },
  { value: "jira:sprint", label: "Sprint (Jira) · Historias activas" },
  { value: "jira:metrics", label: "Sprint (Jira) · Métricas" },
  { value: "vault:all", label: "Bóveda · Todas" },
  { value: "vault:favorites", label: "Bóveda · Favoritos" }
];

const inputClass =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-soft)] px-3 py-2 text-[13px] text-[var(--text)] placeholder:text-[var(--muted)] transition focus:border-[var(--primary)] focus:bg-[var(--panel)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/25";
const labelClass = "text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]";
const hintClass = "text-[11.5px] leading-relaxed text-[var(--muted)]";
const primaryButton =
  "inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-b from-[var(--primary)] to-[var(--primary-strong)] px-3 text-xs font-semibold text-white shadow-sm transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButton =
  "inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--line-strong)] bg-[var(--panel-soft)] px-3 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--card-hover)] disabled:cursor-not-allowed disabled:opacity-50";

function Section({
  icon,
  title,
  description,
  children,
  actions
}: {
  icon: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] shadow-sm">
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

function NumberField({
  id,
  label,
  hint,
  value,
  min,
  max,
  onChange
}: {
  id: string;
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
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
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) => onChange(e.target.valueAsNumber)}
        className={cn(inputClass, "max-w-[140px]")}
      />
      <span className={hintClass}>
        {hint} ({min}–{max})
      </span>
    </div>
  );
}

export function SettingsPanel({ onNotify, onSettingsSaved, onJiraConnectionSaved }: SettingsPanelProps) {
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saved, setSaved] = useState<AppSettings | null>(null);
  const [draft, setDraft] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);

  const [jira, setJira] = useState<JiraConnectionInfo | null>(null);
  const [jiraForm, setJiraForm] = useState({ baseUrl: "", email: "", boardId: "", apiToken: "" });
  const [jiraSaving, setJiraSaving] = useState(false);
  const [jiraTesting, setJiraTesting] = useState(false);
  const [jiraTest, setJiraTest] = useState<JiraConnectionTestResult | null>(null);

  const [columns, setColumns] = useState<BoardColumnInfo[] | null>(null);
  const [columnsLoading, setColumnsLoading] = useState(false);
  const [columnsError, setColumnsError] = useState<string | null>(null);

  const loadColumns = useCallback(async () => {
    setColumnsLoading(true);
    setColumnsError(null);
    try {
      const res = await api.getBoardColumns();
      setColumns(res.columns);
    } catch (err) {
      setColumns(null);
      setColumnsError(err instanceof Error ? err.message : "No se pudieron cargar las columnas");
    } finally {
      setColumnsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .getSettings()
      .then((res) => {
        if (!active) return;
        setSaved(res.settings);
        setDraft(res.settings);
        setJira(res.jira);
        setJiraForm({
          baseUrl: res.jira.baseUrl,
          email: res.jira.email,
          boardId: res.jira.boardId,
          apiToken: ""
        });
        if (res.jira.configured) loadColumns();
      })
      .catch((err) => {
        if (active) setLoadError(err instanceof Error ? err.message : "Error cargando configuración");
      });
    return () => {
      active = false;
    };
  }, [loadColumns]);

  const dirty = useMemo(
    () => Boolean(saved && draft && JSON.stringify(saved) !== JSON.stringify(draft)),
    [saved, draft]
  );

  const jiraDirty = Boolean(
    jira &&
      (jiraForm.baseUrl !== jira.baseUrl ||
        jiraForm.email !== jira.email ||
        jiraForm.boardId !== jira.boardId ||
        jiraForm.apiToken !== "")
  );

  const update = <K extends keyof AppSettings>(section: K, patch: Partial<AppSettings[K]>) => {
    setDraft((prev) => (prev ? { ...prev, [section]: { ...prev[section], ...patch } } : prev));
  };

  const setColumnStage = (columnName: string, stage: JiraStage | "auto") => {
    setDraft((prev) => {
      if (!prev) return prev;
      const key = columnName.trim().toLowerCase();
      const next = { ...prev.metrics.columnStages };
      if (stage === "auto") delete next[key];
      else next[key] = stage;
      return { ...prev, metrics: { ...prev.metrics, columnStages: next } };
    });
  };

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const res = await api.updateSettings(draft);
      setSaved(res.settings);
      setDraft(res.settings);
      onSettingsSaved(res.settings);
      onNotify("Configuración guardada", "success");
      if (jira?.configured) loadColumns();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "No se pudo guardar", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleTestJira = async () => {
    setJiraTesting(true);
    setJiraTest(null);
    try {
      setJiraTest(await api.testJiraConnection(jiraForm));
    } catch (err) {
      setJiraTest({ ok: false, error: err instanceof Error ? err.message : "Error probando conexión" });
    } finally {
      setJiraTesting(false);
    }
  };

  const handleSaveJira = async () => {
    setJiraSaving(true);
    try {
      const res = await api.updateJiraConnection(jiraForm);
      setJira(res.jira);
      setJiraForm({
        baseUrl: res.jira.baseUrl,
        email: res.jira.email,
        boardId: res.jira.boardId,
        apiToken: ""
      });
      onJiraConnectionSaved();
      onNotify("Conexión con Jira guardada", "success");
      if (res.jira.configured) loadColumns();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "No se pudo guardar la conexión", "error");
    } finally {
      setJiraSaving(false);
    }
  };

  if (loadError) {
    return (
      <div className="flex flex-1 items-center justify-center bg-[var(--list-bg)] p-8 text-center">
        <div>
          <div className="text-sm font-bold text-red-500">No se pudo cargar la configuración</div>
          <p className="mt-1 text-xs text-[var(--muted)]">{loadError}</p>
        </div>
      </div>
    );
  }

  if (!draft || !jira) {
    return (
      <div className="flex flex-1 flex-col gap-3 bg-[var(--list-bg)] p-6">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-40 animate-pulse rounded-2xl border border-[var(--line)] bg-[var(--card-bg)]" />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-[var(--list-bg)]">
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--chrome)] px-5 py-3">
        <div className="min-w-0">
          <h1 className="text-[15px] font-bold tracking-tight text-[var(--text)]">Configuración</h1>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            Ajusta la app a tu forma de trabajar. Todo se guarda en tu equipo.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {dirty && (
            <>
              <span className="text-xs font-medium text-amber-600 dark:text-amber-400">Cambios sin guardar</span>
              <button type="button" onClick={() => setDraft(saved)} className={secondaryButton}>
                Descartar
              </button>
            </>
          )}
          <button type="button" onClick={handleSave} disabled={!dirty || saving} className={primaryButton}>
            <Save className="h-3.5 w-3.5" />
            {saving ? "Guardando…" : "Guardar cambios"}
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid max-w-4xl gap-4 px-5 py-5">
          {/* Jira connection */}
          <Section
            icon={<Link2 className="h-4 w-4" />}
            title="Conexión con Jira"
            description="Se guarda en el archivo .env.local de tu equipo. El token nunca se envía al navegador ni se incluye en respaldos o exportaciones."
            actions={
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold",
                  jira.configured
                    ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                )}
              >
                {jira.configured ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                {jira.configured ? "Configurada" : "Sin configurar"}
              </span>
            }
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5 sm:col-span-2">
                <label htmlFor="jira-url" className={labelClass}>
                  URL de Jira
                </label>
                <input
                  id="jira-url"
                  type="url"
                  value={jiraForm.baseUrl}
                  onChange={(e) => setJiraForm((f) => ({ ...f, baseUrl: e.target.value }))}
                  placeholder="https://tu-empresa.atlassian.net"
                  className={inputClass}
                />
              </div>
              <div className="grid gap-1.5">
                <label htmlFor="jira-email" className={labelClass}>
                  Correo
                </label>
                <input
                  id="jira-email"
                  type="email"
                  value={jiraForm.email}
                  onChange={(e) => setJiraForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="tu-correo@empresa.com"
                  className={inputClass}
                />
              </div>
              <div className="grid gap-1.5">
                <label htmlFor="jira-board" className={labelClass}>
                  ID del tablero
                </label>
                <input
                  id="jira-board"
                  inputMode="numeric"
                  value={jiraForm.boardId}
                  onChange={(e) => setJiraForm((f) => ({ ...f, boardId: e.target.value }))}
                  placeholder="123"
                  className={inputClass}
                />
                <span className={hintClass}>Es el número que aparece en la URL del tablero: …/boards/123</span>
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <label htmlFor="jira-token" className={labelClass}>
                  Token de API
                </label>
                <input
                  id="jira-token"
                  type="password"
                  autoComplete="off"
                  value={jiraForm.apiToken}
                  onChange={(e) => setJiraForm((f) => ({ ...f, apiToken: e.target.value }))}
                  placeholder={jira.hasToken ? "•••••••• guardado · escribe uno nuevo solo para reemplazarlo" : "Pega tu token de API"}
                  className={inputClass}
                />
                <span className={hintClass}>
                  Se crea en id.atlassian.com → Seguridad → Tokens de API.
                </span>
              </div>
            </div>

            {jiraTest && (
              <div
                className={cn(
                  "mt-4 rounded-xl border px-3.5 py-2.5 text-xs",
                  jiraTest.ok
                    ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-red-500/35 bg-red-500/10 text-red-600 dark:text-red-400"
                )}
              >
                {jiraTest.ok ? (
                  <>
                    Conexión correcta{jiraTest.user ? ` como ${jiraTest.user}` : ""}
                    {jiraTest.board ? ` · Tablero «${jiraTest.board.name}»` : ""}.
                    {jiraDirty && " Recuerda guardar la conexión."}
                  </>
                ) : (
                  <>
                    {jiraTest.user ? `Autenticado como ${jiraTest.user}. ` : ""}
                    {jiraTest.error || "No se pudo conectar."}
                  </>
                )}
              </div>
            )}

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={handleTestJira} disabled={jiraTesting} className={secondaryButton}>
                <PlugZap className={cn("h-3.5 w-3.5", jiraTesting && "animate-pulse")} />
                {jiraTesting ? "Probando…" : "Probar conexión"}
              </button>
              <button
                type="button"
                onClick={handleSaveJira}
                disabled={!jiraDirty || jiraSaving}
                className={primaryButton}
              >
                <Save className="h-3.5 w-3.5" />
                {jiraSaving ? "Guardando…" : "Guardar conexión"}
              </button>
            </div>
          </Section>

          {/* Board columns → stages */}
          <Section
            icon={<Columns3 className="h-4 w-4" />}
            title="Columnas del tablero"
            description="Indica en qué etapa está cada columna de tu tablero. Las métricas usan esto para medir el tiempo en desarrollo y en QA, y para detectar historias devueltas (de QA o Hecho a Desarrollo)."
            actions={
              jira.configured && (
                <button type="button" onClick={loadColumns} disabled={columnsLoading} className={secondaryButton}>
                  <RefreshCw className={cn("h-3.5 w-3.5", columnsLoading && "animate-spin")} />
                  Recargar
                </button>
              )
            }
          >
            {!jira.configured ? (
              <p className={hintClass}>Configura la conexión con Jira para ver las columnas de tu tablero.</p>
            ) : columnsError ? (
              <p className="text-xs text-red-500">{columnsError}</p>
            ) : !columns ? (
              <div className="h-24 animate-pulse rounded-xl bg-[var(--panel-soft)]" />
            ) : columns.length === 0 ? (
              <p className={hintClass}>El tablero no devolvió columnas.</p>
            ) : (
              <div className="overflow-hidden rounded-xl border border-[var(--line)]">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-[var(--panel-soft)] text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                    <tr>
                      <th className="px-3.5 py-2">Columna</th>
                      <th className="px-3.5 py-2 max-sm:hidden">Estados de Jira</th>
                      <th className="w-[230px] px-3.5 py-2">Etapa</th>
                    </tr>
                  </thead>
                  <tbody>
                    {columns.map((column) => {
                      const key = column.name.trim().toLowerCase();
                      const manual = draft.metrics.columnStages[key];
                      return (
                        <tr key={column.name} className="border-t border-[var(--line)]">
                          <td className="px-3.5 py-2.5 font-semibold text-[var(--text)]">{column.name}</td>
                          <td className="px-3.5 py-2.5 text-xs text-[var(--muted)] max-sm:hidden">
                            {column.statuses.length ? column.statuses.join(", ") : "—"}
                          </td>
                          <td className="px-3.5 py-2">
                            <select
                              aria-label={`Etapa de ${column.name}`}
                              value={manual || "auto"}
                              onChange={(e) => setColumnStage(column.name, e.target.value as JiraStage | "auto")}
                              className={cn(inputClass, "py-1.5", manual && "border-[var(--primary-border)]")}
                            >
                              <option value="auto">Automático · {STAGE_LABELS[column.autoStage]}</option>
                              {STAGE_ORDER.map((stage) => (
                                <option key={stage} value={stage}>
                                  {STAGE_LABELS[stage]}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          {/* Metrics */}
          <Section
            icon={<BarChart3 className="h-4 w-4" />}
            title="Métricas"
            description="Cuánta historia mirar y cada cuánto volver a consultar Jira."
          >
            <div className="grid gap-5 sm:grid-cols-2">
              <NumberField
                id="metrics-sprints"
                label="Sprints cerrados a analizar"
                hint="Además del sprint activo"
                value={draft.metrics.closedSprints}
                min={1}
                max={20}
                onChange={(value) => update("metrics", { closedSprints: value })}
              />
              <NumberField
                id="metrics-cache"
                label="Minutos de caché"
                hint="0 = consultar Jira siempre"
                value={draft.metrics.cacheMinutes}
                min={0}
                max={60}
                onChange={(value) => update("metrics", { cacheMinutes: value })}
              />
            </div>
          </Section>

          {/* General */}
          <Section
            icon={<LayoutDashboard className="h-4 w-4" />}
            title="General"
            description="Cómo se abre la app."
          >
            <div className="grid max-w-sm gap-1.5">
              <label htmlFor="general-view" className={labelClass}>
                Vista al abrir
              </label>
              <select
                id="general-view"
                value={draft.general.defaultView}
                onChange={(e) => update("general", { defaultView: e.target.value as ViewKey })}
                className={inputClass}
              >
                {DEFAULT_VIEW_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </Section>

          {/* Backups */}
          <Section
            icon={<Archive className="h-4 w-4" />}
            title="Respaldos automáticos"
            description="Se guarda una copia de data.json al arrancar, antes de importar y cada cierto número de cambios."
          >
            <div className="grid gap-5 sm:grid-cols-2">
              <NumberField
                id="backups-keep"
                label="Respaldos a conservar"
                hint="Los más antiguos se borran"
                value={draft.backups.keep}
                min={5}
                max={500}
                onChange={(value) => update("backups", { keep: value })}
              />
              <NumberField
                id="backups-every"
                label="Respaldar cada"
                hint="Número de cambios"
                value={draft.backups.everyNChanges}
                min={1}
                max={500}
                onChange={(value) => update("backups", { everyNChanges: value })}
              />
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
