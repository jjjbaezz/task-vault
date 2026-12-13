import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  Clock,
  ExternalLink,
  Hourglass,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Target,
  TrendingUp
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import type { JiraAnalyzedIssue, JiraIssue, JiraMetricsPayload, JiraSprint } from "../types";
import {
  businessMsBetween,
  cn,
  daysRemaining,
  formatSprintDaysTooltip,
  getInitials
} from "../lib/utils";
import { InfoPopover } from "./InfoPopover";
import { OverlayDropdown, type DropdownOption } from "./OverlayDropdown";

interface MetricsDashboardProps {
  metrics: JiraMetricsPayload | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onInspectIssue: (issue: JiraIssue) => void;
}

function shortSprintName(name: string): string {
  if (name.length <= 18) return name;
  return `${name.slice(0, 16)}…`;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function toPoints(value: number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isBug(issueType: string): boolean {
  const v = (issueType || "").toLowerCase();
  return v.includes("bug") || v.includes("defecto");
}

function isStory(issueType: string): boolean {
  const v = (issueType || "").toLowerCase();
  return v.includes("story") || v.includes("historia");
}

function sprintTimeElapsedPct(sprint: JiraSprint | undefined): number | null {
  if (!sprint?.startDate || !sprint?.endDate) return null;
  const start = Date.parse(sprint.startDate);
  const end = Date.parse(sprint.endDate);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return null;
  const now = Date.now();
  const totalBusiness = businessMsBetween(start, end);
  const ratio =
    totalBusiness > 0
      ? businessMsBetween(start, Math.min(now, end)) / totalBusiness
      : (now - start) / (end - start);
  return Math.max(0, Math.min(100, Math.round(ratio * 100)));
}

function summarizeClientIssues(issues: JiraAnalyzedIssue[]) {
  let totalPoints = 0;
  let completedPoints = 0;
  let completedCount = 0;
  let totalStories = 0;
  let totalBugs = 0;
  let openBugs = 0;
  let returnedIssuesCount = 0;
  let totalReturnEvents = 0;
  let ftrEligible = 0;
  let ftrPassed = 0;
  let carryOverCount = 0;
  let carryOverPoints = 0;

  const cycleSamples: number[] = [];
  const devSamples: number[] = [];
  const qaSamples: number[] = [];
  const blockedSamples: number[] = [];

  for (const issue of issues) {
    const pts = toPoints(issue.storyPoints);
    totalPoints += pts;
    if (issue.done) {
      completedCount += 1;
      completedPoints += pts;
    }
    const story = isStory(issue.issueType);
    if (isBug(issue.issueType)) {
      totalBugs += 1;
      if (!issue.done) openBugs += 1;
    } else if (story) {
      totalStories += 1;
    }

    if (story && issue.returnCount > 0) {
      returnedIssuesCount += 1;
      totalReturnEvents += issue.returnCount;
    }
    if (story && (issue.done || issue.reachedQaOrDone)) {
      ftrEligible += 1;
      if (issue.returnCount === 0) ftrPassed += 1;
    }
    if (issue.carryOver) {
      carryOverCount += 1;
      carryOverPoints += pts;
    }
    if (typeof issue.cycleTimeDays === "number") cycleSamples.push(issue.cycleTimeDays);
    if (issue.devDays > 0) devSamples.push(issue.devDays);
    if (issue.qaDays > 0) qaSamples.push(issue.qaDays);
    if (issue.blockedDays > 0) blockedSamples.push(issue.blockedDays);
  }

  const median = (arr: number[]) => {
    if (!arr.length) return 0;
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const val = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
    return round1(val);
  };

  const totalCount = issues.length;
  const completionRate = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const pointsCompletionRate =
    totalPoints > 0 ? Math.round((completedPoints / totalPoints) * 100) : completionRate;
  const firstTimeRightRate =
    ftrEligible > 0 ? Math.round((ftrPassed / ftrEligible) * 100) : 100;

  return {
    totalCount,
    completedCount,
    remainingCount: totalCount - completedCount,
    totalPoints,
    completedPoints,
    remainingPoints: Math.max(0, totalPoints - completedPoints),
    completionRate,
    pointsCompletionRate,
    totalStories,
    totalBugs,
    openBugs,
    returnedIssuesCount,
    totalReturnEvents,
    firstTimeRightRate,
    ftrEligible,
    carryOverCount,
    carryOverPoints,
    avgCycleTimeDays: median(cycleSamples),
    avgDevDays: median(devSamples),
    avgQaDays: median(qaSamples),
    avgBlockedDays: median(blockedSamples)
  };
}

export function MetricsDashboard({
  metrics,
  loading,
  error,
  onRefresh,
  onInspectIssue
}: MetricsDashboardProps) {
  const [personFilter, setPersonFilter] = useState<string>("__me__");
  const [selectedSprintId, setSelectedSprintId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"returned" | "aging">("returned");
  const [returnedRange, setReturnedRange] = useState<"sprint" | "all">("all");

  useEffect(() => {
    if (metrics?.active && !selectedSprintId) {
      setSelectedSprintId(String(metrics.active.sprint.id));
    }
  }, [metrics?.active, selectedSprintId]);

  const filterByPerson = useMemo(() => {
    return (issues: JiraAnalyzedIssue[]) => {
      if (personFilter === "__team__") return issues;
      if (personFilter === "__me__") {
        const u = metrics?.user;
        if (!u) return issues;
        return issues.filter((i) => {
          if (u.accountId && i.assigneeAccountId) return i.assigneeAccountId === u.accountId;
          if (u.displayName) return i.assignee.toLowerCase() === u.displayName.toLowerCase();
          return false;
        });
      }
      return issues.filter((i) => i.assignee === personFilter);
    };
  }, [personFilter, metrics?.user]);

  const activeEntry = useMemo(() => {
    if (!metrics?.history.length) return null;
    return (
      metrics.history.find((h) => String(h.sprint.id) === selectedSprintId) ||
      metrics.active ||
      metrics.history[metrics.history.length - 1]
    );
  }, [metrics, selectedSprintId]);

  const selectedSprintIssues = useMemo(
    () => (activeEntry ? filterByPerson(activeEntry.issues || []) : []),
    [activeEntry, filterByPerson]
  );

  const currentSummary = useMemo(
    () => summarizeClientIssues(selectedSprintIssues),
    [selectedSprintIssues]
  );

  const historySeries = useMemo(() => {
    if (!metrics?.history) return [];
    return metrics.history.map((entry) => {
      const scoped = filterByPerson(entry.issues || []);
      const stats = summarizeClientIssues(scoped);
      return {
        sprintId: entry.sprint.id,
        state: entry.sprint.state,
        name: shortSprintName(entry.sprint.name),
        fullName: entry.sprint.name,
        comprometidos: stats.totalPoints,
        completados: stats.completedPoints,
        cumplimiento: stats.pointsCompletionRate,
        carryOver: stats.carryOverCount,
        historias: stats.totalStories,
        bugs: stats.totalBugs,
        devueltas: stats.returnedIssuesCount,
        ftr: stats.firstTimeRightRate,
        avgDevDays: stats.avgDevDays,
        avgQaDays: stats.avgQaDays,
        avgBlockedDays: stats.avgBlockedDays,
        avgCycleTimeDays: stats.avgCycleTimeDays
      };
    });
  }, [metrics, filterByPerson]);

  const velocityStats = useMemo(() => {
    const closed = historySeries.filter((s) => s.state === "closed");
    const sample = closed.length > 0 ? closed : historySeries;
    if (!sample.length) return { avg: 0, trendPct: null as number | null };
    const avg = round1(sample.reduce((acc, s) => acc + s.completados, 0) / sample.length);
    if (sample.length < 4) return { avg, trendPct: null as number | null };
    const half = Math.floor(sample.length / 2);
    const prevAvg =
      sample.slice(0, half).reduce((a, s) => a + s.completados, 0) / Math.max(1, half);
    const recentAvg =
      sample.slice(half).reduce((a, s) => a + s.completados, 0) /
      Math.max(1, sample.length - half);
    const trendPct = prevAvg > 0 ? Math.round(((recentAvg - prevAvg) / prevAvg) * 100) : null;
    return { avg, trendPct };
  }, [historySeries]);

  // Aggregate stage flow durations across recent sprints or selected sprint
  const stageFlowData = useMemo(() => {
    const issuesPool = selectedSprintIssues.some(
      (i) => i.devDays > 0 || i.qaDays > 0 || i.blockedDays > 0
    )
      ? selectedSprintIssues
      : (metrics?.history || []).flatMap((h) => filterByPerson(h.issues || []));
    const s = summarizeClientIssues(issuesPool);
    return [
      { stage: "Desarrollo (In Progress)", days: s.avgDevDays, color: "#3b82f6" },
      { stage: "QA / Inspection", days: s.avgQaDays, color: "#8b5cf6" },
      { stage: "Bloqueado (Waiting)", days: s.avgBlockedDays, color: "#f59e0b" }
    ];
  }, [selectedSprintIssues, metrics?.history, filterByPerson]);

  // All returned Stories across fetched sprints (for KPI total)
  const allReturnedCount = useMemo(() => {
    const keys = new Set<string>();
    for (const entry of metrics?.history || []) {
      for (const issue of filterByPerson(entry.issues || [])) {
        if (isStory(issue.issueType) && issue.returnCount > 0) keys.add(issue.key);
      }
    }
    return keys.size;
  }, [metrics?.history, filterByPerson]);

  // Returned Stories list (sprint only OR across all fetched sprints deduplicated by key)
  const returnedRows = useMemo(() => {
    const sourceEntries =
      returnedRange === "sprint" && activeEntry ? [activeEntry] : metrics?.history || [];
    const byKey = new Map<string, { issue: JiraAnalyzedIssue; sprintName: string }>();
    for (const entry of sourceEntries) {
      for (const issue of filterByPerson(entry.issues || [])) {
        if (isStory(issue.issueType) && issue.returnCount > 0) {
          byKey.set(issue.key, { issue, sprintName: entry.sprint.name });
        }
      }
    }
    return [...byKey.values()].sort((a, b) => {
      const lastA = a.issue.returnEvents[a.issue.returnEvents.length - 1]?.at || "";
      const lastB = b.issue.returnEvents[b.issue.returnEvents.length - 1]?.at || "";
      return lastB.localeCompare(lastA);
    });
  }, [returnedRange, activeEntry, metrics?.history, filterByPerson]);

  // Aging WIP list (active non-done, non-todo issues in selected sprint)
  const agingRows = useMemo(() => {
    return selectedSprintIssues
      .filter((i) => !i.done && i.stage !== "todo")
      .sort((a, b) => b.agingDays - a.agingDays);
  }, [selectedSprintIssues]);

  const stuckCount = agingRows.filter((i) => i.agingDays >= 3).length;

  const sprintOptions = useMemo<DropdownOption[]>(() => {
    if (!metrics?.history) return [];
    return [...metrics.history]
      .reverse()
      .map((entry) => ({
        key: String(entry.sprint.id),
        label: entry.sprint.name,
        badge: entry.sprint.state === "active" ? "Activo" : "Cerrado"
      }));
  }, [metrics]);

  const personOptions = useMemo<DropdownOption[]>(() => {
    const list: DropdownOption[] = [
      {
        key: "__me__",
        label: metrics?.user?.displayName
          ? `Mi desempeño (${metrics.user.displayName})`
          : "Mi desempeño",
        badge: "Yo"
      },
      { key: "__team__", label: "Todo el equipo", badge: "Equipo" }
    ];
    for (const person of metrics?.assignees || []) {
      if (
        metrics?.user?.displayName &&
        person.displayName.toLowerCase() === metrics.user.displayName.toLowerCase()
      ) {
        continue;
      }
      list.push({ key: person.displayName, label: person.displayName });
    }
    return list;
  }, [metrics?.assignees, metrics?.user]);

  const remainingDays = daysRemaining(activeEntry?.sprint.endDate);
  const elapsedPct =
    activeEntry?.sprint.state === "active" ? sprintTimeElapsedPct(activeEntry.sprint) : null;

  if (loading && !metrics) {
    return (
      <div className="flex-1 overflow-y-auto bg-[var(--list-bg)] p-6">
        <div className="mx-auto grid max-w-6xl gap-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-32 animate-pulse rounded-2xl border border-[var(--line)] bg-[var(--card-bg)]"
              />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="h-72 animate-pulse rounded-2xl border border-[var(--line)] bg-[var(--card-bg)]" />
            <div className="h-72 animate-pulse rounded-2xl border border-[var(--line)] bg-[var(--card-bg)]" />
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center bg-[var(--list-bg)] p-8 text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-red-500/30 bg-red-500/10 text-red-500">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h3 className="text-base font-bold text-[var(--text)]">No se pudieron cargar las métricas</h3>
        <p className="mt-1 max-w-md text-xs text-[var(--muted)]">{error}</p>
        <button
          type="button"
          onClick={onRefresh}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-white"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Reintentar</span>
        </button>
      </div>
    );
  }

  const scopeLabel =
    personFilter === "__me__"
      ? "Personal"
      : personFilter === "__team__"
        ? "Equipo"
        : personFilter;

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-[var(--list-bg)]">
      {/* Sticky Header */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--chrome)] px-5 py-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <h1 className="truncate text-[15px] font-bold tracking-tight text-[var(--text)]">
            Métricas y Desempeño · {scopeLabel}
          </h1>
          <InfoPopover label="¿De dónde salen estas métricas?" title="De dónde salen estas métricas">
            <p>
              Se calculan con el historial real de cambios de Jira (changelog) de los últimos{" "}
              <strong className="text-[var(--text)]">{metrics?.history.length || 0} sprints</strong>: cuándo entró
              cada historia a cada columna y cuánto tiempo estuvo ahí.
            </p>
            {metrics?.boardColumns?.length ? (
              <>
                <div className="mt-2.5 text-[10.5px] font-bold uppercase tracking-wider text-[var(--muted)]">
                  Flujo del tablero
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  {metrics.boardColumns.map((column, index) => (
                    <span key={column} className="inline-flex items-center gap-1">
                      {index > 0 && <span className="text-[var(--muted)]">→</span>}
                      <span className="rounded-md border border-[var(--line)] bg-[var(--panel-soft)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--text)]">
                        {column}
                      </span>
                    </span>
                  ))}
                </div>
              </>
            ) : null}
          </InfoPopover>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {sprintOptions.length > 0 && (
            <OverlayDropdown
              label="Sprint"
              options={sprintOptions}
              value={String(activeEntry?.sprint.id || "")}
              onChange={setSelectedSprintId}
              searchable
              searchPlaceholder="Buscar sprint por nombre..."
              highlightActive={false}
            />
          )}

          <OverlayDropdown
            label="Persona"
            options={personOptions}
            value={personFilter}
            onChange={setPersonFilter}
            searchable
            searchPlaceholder="Buscar desarrollador..."
            highlightActive={false}
          />

          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--panel-soft)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--line-strong)] hover:text-[var(--text)]"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            <span>Actualizar</span>
          </button>
        </div>
      </div>

      {/* Main Scroll Content */}
      <div className="flex-1 overflow-y-auto p-5">
        <div className="mx-auto grid max-w-6xl gap-5">
          {/* 4 High-Signal KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {/* KPI 1: Avance & Ritmo */}
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--card-bg)] p-4 shadow-sm">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--muted)]">
                <span className="flex items-center gap-0.5">
                  <span>Avance y Ritmo</span>
                  <InfoPopover label="¿Qué mide Avance y Ritmo?" title="Avance y Ritmo">
                    <p>
                      Story Points terminados sobre el total del sprint. Usa los puntos actuales de cada ítem, incluidos los
                      que se agregaron después de empezar.
                    </p>
                    <p className="mt-1.5">
                      <strong className="text-[var(--text)]">La marca vertical</strong> de la barra es el tiempo hábil
                      (lun–vie) que ya pasó del sprint (solo en el sprint activo). Si la barra va por detrás de la marca,
                      vas más lento de lo necesario para terminar a tiempo.
                    </p>
                    <p className="mt-1.5">
                      <strong className="text-[var(--text)]">Carry-over:</strong> ítems que ya estaban en el sprint anterior
                      y no se terminaron ahí.
                    </p>
                  </InfoPopover>
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/12 text-blue-500">
                  <Target className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-bold tracking-tight text-[var(--text)]">
                  {currentSummary.completedPoints}
                </span>
                <span className="text-sm font-medium text-[var(--muted)]">
                  / {currentSummary.totalPoints} SP
                </span>
                <span className="ml-auto rounded-full bg-blue-500/12 px-2 py-0.5 text-xs font-bold text-blue-500">
                  {currentSummary.pointsCompletionRate}%
                </span>
              </div>
              {/* Progress bar with elapsed sprint time marker */}
              <div className="relative mt-3 h-2 w-full rounded-full bg-[var(--panel-soft)]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-blue-500 to-indigo-500 transition-all duration-500"
                  style={{ width: `${Math.min(100, currentSummary.pointsCompletionRate)}%` }}
                />
                {elapsedPct !== null && (
                  <div
                    className="absolute -top-0.5 h-3 w-0.5 rounded-full bg-amber-400"
                    style={{ left: `${elapsedPct}%` }}
                    title={`Tiempo transcurrido del sprint: ${elapsedPct}% (días hábiles)`}
                  />
                )}
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--muted)]">
                <span>
                  {elapsedPct !== null
                    ? `Sprint: ${elapsedPct}% tiempo`
                    : `${currentSummary.completedCount}/${currentSummary.totalCount} ítems`}
                </span>
                {activeEntry?.sprint.state === "active" && remainingDays !== null ? (
                  <span
                    className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)]"
                    title={formatSprintDaysTooltip(activeEntry.sprint.endDate)}
                  >
                    <CalendarClock className="h-3 w-3" />
                    {remainingDays}d hábiles
                  </span>
                ) : currentSummary.carryOverCount > 0 ? (
                  <span className="font-medium text-amber-500">
                    {currentSummary.carryOverCount} carry-over
                  </span>
                ) : null}
              </div>
            </div>

            {/* KPI 2: Velocity Promedio */}
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--card-bg)] p-4 shadow-sm">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--muted)]">
                <span className="flex items-center gap-0.5">
                  <span>Velocity Promedio</span>
                  <InfoPopover label="¿Qué mide la Velocity?" title="Velocity promedio">
                    <p>
                      Promedio de Story Points terminados por sprint en los sprints ya cerrados que se cargaron. El sprint
                      activo no cuenta porque todavía no termina.
                    </p>
                    <p className="mt-1.5">
                      <strong className="text-[var(--text)]">El % de tendencia</strong> compara la mitad más reciente de esos
                      sprints con la mitad más antigua: verde si ahora terminas más, rojo si terminas menos. Aparece a partir de
                      4 sprints cerrados.
                    </p>
                    <p className="mt-1.5">Respeta el filtro de Persona.</p>
                  </InfoPopover>
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/12 text-indigo-500">
                  <TrendingUp className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-bold tracking-tight text-[var(--text)]">
                  {velocityStats.avg}
                </span>
                <span className="text-sm font-medium text-[var(--muted)]">SP / sprint</span>
                {velocityStats.trendPct !== null && (
                  <span
                    className={cn(
                      "ml-auto inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-bold",
                      velocityStats.trendPct >= 0
                        ? "bg-emerald-500/12 text-emerald-500"
                        : "bg-red-500/12 text-red-500"
                    )}
                  >
                    {velocityStats.trendPct >= 0 ? (
                      <ArrowUpRight className="h-3 w-3" />
                    ) : (
                      <ArrowDownRight className="h-3 w-3" />
                    )}
                    {Math.abs(velocityStats.trendPct)}%
                  </span>
                )}
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-[var(--muted)]">
                <span>Cerrados en sprint</span>
                <span className="font-semibold text-[var(--text)]">
                  {currentSummary.completedCount} / {currentSummary.totalCount} ítems
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--muted)]">
                <span>Carry-over arrastrado</span>
                <span className={cn(currentSummary.carryOverCount > 0 && "font-semibold text-amber-500")}>
                  {currentSummary.carryOverCount} ({currentSummary.carryOverPoints} SP)
                </span>
              </div>
            </div>

            {/* KPI 3: Calidad / First-Time-Right (Solo Stories) */}
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--card-bg)] p-4 shadow-sm">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--muted)]">
                <span className="flex items-center gap-0.5">
                  <span>Calidad · Solo Stories</span>
                  <InfoPopover label="¿Qué es First-Time-Right?" title="First-Time-Right">
                    <p>
                      De las Stories que llegaron a QA/Inspection o a Done, el % que <strong className="text-[var(--text)]">nunca
                      fue devuelto</strong>.
                    </p>
                    <p className="mt-1.5">
                      <strong className="text-[var(--text)]">Devuelta</strong> = pasó de QA/Inspection o Done de vuelta a
                      desarrollo (por ejemplo, In Progress o Fixing).
                    </p>
                    <p className="mt-1.5">
                      Bugs y Tasks no cuentan. Si todavía ninguna Story llegó a QA, se muestra 100%.
                    </p>
                  </InfoPopover>
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/12 text-emerald-500">
                  <ShieldCheck className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-bold tracking-tight text-[var(--text)]">
                  {currentSummary.firstTimeRightRate}%
                </span>
                <span className="text-xs font-medium text-[var(--muted)]">First-Time-Right</span>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1 text-[var(--muted)]">
                  <RotateCcw className="h-3.5 w-3.5 text-red-500" />
                  Stories devueltas (sprint)
                </span>
                <span
                  className={cn(
                    "font-bold",
                    currentSummary.returnedIssuesCount > 0 ? "text-red-500" : "text-emerald-500"
                  )}
                >
                  {currentSummary.returnedIssuesCount} ({currentSummary.totalReturnEvents} regresos)
                </span>
              </div>
              <div className="mt-1 text-[11px] text-[var(--muted)]">
                Últimos {metrics?.history.length || 0} sprints: {allReturnedCount} stories devueltas
              </div>
            </div>

            {/* KPI 4: Cycle Time & Aging WIP */}
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--card-bg)] p-4 shadow-sm">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--muted)]">
                <span className="flex items-center gap-0.5">
                  <span>Tiempo de Ciclo</span>
                  <InfoPopover label="¿Qué mide el Tiempo de Ciclo?" title="Tiempo de ciclo">
                    <p>
                      Días desde que un ítem entró por primera vez a desarrollo hasta que llegó a Done. Solo cuenta lo
                      terminado.
                    </p>
                    <p className="mt-1.5">
                      Se usa la <strong className="text-[var(--text)]">mediana</strong> (el valor del medio), así un ítem
                      atascado durante semanas no infla el número.
                    </p>
                    <p className="mt-1.5">
                      <strong className="text-[var(--text)]">Dev · QA · Bloq:</strong> mediana de días en cada etapa.
                    </p>
                    <p className="mt-1.5">
                      <strong className="text-[var(--text)]">WIP estancado:</strong> ítems en curso que llevan 3 días o más
                      sin cambiar de estado. Son días de calendario, fines de semana incluidos.
                    </p>
                  </InfoPopover>
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/12 text-amber-500">
                  <Clock className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-bold tracking-tight text-[var(--text)]">
                  {currentSummary.avgCycleTimeDays || stageFlowData[0].days}
                </span>
                <span className="text-sm font-medium text-[var(--muted)]">días (mediana)</span>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-[var(--muted)]">
                <span>Dev {stageFlowData[0].days}d · QA {stageFlowData[1].days}d · Bloq {stageFlowData[2].days}d</span>
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--muted)]">
                <span>WIP estancado (&ge;3d)</span>
                <span className={cn("font-bold", stuckCount > 0 ? "text-amber-500" : "text-emerald-500")}>
                  {stuckCount} ítems
                </span>
              </div>
            </div>
          </div>

          {/* 3 High-Signal Charts (Zero Noise) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Chart 1: Velocity & Commitment */}
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--card-bg)] p-5 shadow-sm">
              <div className="mb-4">
                <h2 className="text-sm font-bold text-[var(--text)]">
                  Velocidad y Cumplimiento por Sprint
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  Story Points comprometidos vs completados ({scopeLabel})
                </p>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={historySeries} margin={{ top: 8, right: 8, left: -16, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: "var(--muted)", fontSize: 11 }}
                      axisLine={{ stroke: "var(--line)" }}
                      tickLine={false}
                    />
                    <YAxis tick={{ fill: "var(--muted)", fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip
                      cursor={{ fill: "var(--primary-soft)" }}
                      contentStyle={{
                        background: "var(--panel)",
                        border: "1px solid var(--line-strong)",
                        borderRadius: "12px",
                        fontSize: "12px",
                        color: "var(--text)"
                      }}
                      labelFormatter={(_, payload) =>
                        (payload?.[0]?.payload as { fullName?: string } | undefined)?.fullName || ""
                      }
                    />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Bar
                      dataKey="comprometidos"
                      name="Comprometidos (SP)"
                      fill="#64748b"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={28}
                    />
                    <Bar
                      dataKey="completados"
                      name="Completados (SP)"
                      fill="#3b82f6"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={28}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Chart 2: Quality (Returned) & Bugs vs Stories */}
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--card-bg)] p-5 shadow-sm">
              <div className="mb-4">
                <h2 className="text-sm font-bold text-[var(--text)]">
                  Calidad (Devueltas) y Mix Historias vs Bugs
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  Evolución de historias devueltas desde Inspection y carga de bugs por sprint
                </p>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={historySeries} margin={{ top: 8, right: 8, left: -16, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: "var(--muted)", fontSize: 11 }}
                      axisLine={{ stroke: "var(--line)" }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: "var(--muted)", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: "var(--primary-soft)" }}
                      contentStyle={{
                        background: "var(--panel)",
                        border: "1px solid var(--line-strong)",
                        borderRadius: "12px",
                        fontSize: "12px",
                        color: "var(--text)"
                      }}
                      labelFormatter={(_, payload) =>
                        (payload?.[0]?.payload as { fullName?: string } | undefined)?.fullName || ""
                      }
                    />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Bar
                      dataKey="historias"
                      name="Historias"
                      stackId="mix"
                      fill="#10b981"
                      radius={[0, 0, 0, 0]}
                      maxBarSize={28}
                    />
                    <Bar
                      dataKey="bugs"
                      name="Bugs"
                      stackId="mix"
                      fill="#f59e0b"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={28}
                    />
                    <Line
                      type="monotone"
                      dataKey="devueltas"
                      name="Devueltas"
                      stroke="#ef4444"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: "#ef4444" }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Chart 3: Flow Bottlenecks (Cycle Time by Stage) */}
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--card-bg)] p-5 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[var(--text)]">
                  Tiempo típico por etapa del flujo (Cuellos de botella)
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  Mediana de días en Desarrollo vs QA/Inspection vs Bloqueado (sin distorsión por tickets antiguos)
                </p>
              </div>
            </div>
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={stageFlowData}
                  layout="vertical"
                  margin={{ top: 4, right: 24, left: 12, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" horizontal={false} />
                  <XAxis
                    type="number"
                    unit="d"
                    tick={{ fill: "var(--muted)", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="stage"
                    width={165}
                    tick={{ fill: "var(--text-secondary)", fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: "var(--primary-soft)" }}
                    formatter={(value) => [`${value} días`, "Promedio"]}
                    contentStyle={{
                      background: "var(--panel)",
                      border: "1px solid var(--line-strong)",
                      borderRadius: "10px",
                      fontSize: "12px",
                      color: "var(--text)"
                    }}
                  />
                  <Bar dataKey="days" radius={[0, 6, 6, 0]} maxBarSize={26}>
                    {stageFlowData.map((entry) => (
                      <Cell key={entry.stage} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Actionable Tables: Returned Stories + Aging WIP */}
          <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--card-bg)] shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--chrome)] px-4 py-3">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveTab("returned")}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                    activeTab === "returned"
                      ? "bg-red-500/12 text-red-500"
                      : "text-[var(--muted)] hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
                  )}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Historias Devueltas</span>
                  <span className="rounded-full bg-red-500/15 px-1.5 py-0.5 text-[10.5px] font-bold">
                    {returnedRows.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("aging")}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                    activeTab === "aging"
                      ? "bg-amber-500/12 text-amber-500"
                      : "text-[var(--muted)] hover:bg-[var(--panel-soft)] hover:text-[var(--text)]"
                  )}
                >
                  <Hourglass className="h-3.5 w-3.5" />
                  <span>WIP Estancado (Aging)</span>
                  <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10.5px] font-bold">
                    {agingRows.length}
                  </span>
                </button>
              </div>

              {activeTab === "returned" && (
                <div className="inline-flex rounded-lg border border-[var(--line)] bg-[var(--panel-soft)] p-0.5 text-[11.5px]">
                  <button
                    type="button"
                    onClick={() => setReturnedRange("all")}
                    className={cn(
                      "rounded-md px-2.5 py-1 font-semibold transition",
                      returnedRange === "all"
                        ? "bg-[var(--primary)] text-white"
                        : "text-[var(--muted)] hover:text-[var(--text)]"
                    )}
                  >
                    Últimos {metrics?.history.length || 0} sprints
                  </button>
                  <button
                    type="button"
                    onClick={() => setReturnedRange("sprint")}
                    className={cn(
                      "rounded-md px-2.5 py-1 font-semibold transition",
                      returnedRange === "sprint"
                        ? "bg-[var(--primary)] text-white"
                        : "text-[var(--muted)] hover:text-[var(--text)]"
                    )}
                  >
                    Solo sprint seleccionado
                  </button>
                </div>
              )}
            </div>

            {activeTab === "returned" ? (
              returnedRows.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                  <ShieldCheck className="mb-2 h-8 w-8 text-emerald-500" />
                  <div className="text-sm font-bold text-[var(--text)]">
                    0 stories devueltas en este rango
                  </div>
                  <p className="mt-1 max-w-md text-xs text-[var(--muted)]">
                    Solo se miden Stories que regresaron desde Inspection / Testing hacia In Progress (Bugs y Tasks excluidos).
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--line)] bg-[var(--panel-soft)] text-[10.5px] font-bold uppercase tracking-wider text-[var(--muted)]">
                        <th className="px-4 py-2.5">Historia</th>
                        <th className="px-3 py-2.5">Responsable</th>
                        <th className="px-3 py-2.5">Transición</th>
                        <th className="px-3 py-2.5">Devuelta por</th>
                        <th className="px-3 py-2.5 text-center">Veces</th>
                        <th className="px-3 py-2.5 text-center">SP</th>
                        <th className="px-4 py-2.5 text-right">Acción</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {returnedRows.map(({ issue, sprintName }) => {
                        const lastEvt = issue.returnEvents[issue.returnEvents.length - 1];
                        return (
                          <tr
                            key={issue.key}
                            onClick={() => onInspectIssue(issue)}
                            className="cursor-pointer transition hover:bg-[var(--card-hover)]"
                          >
                            <td className="max-w-[320px] px-4 py-3">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-[11px] font-bold text-[var(--primary)]">
                                  {issue.key}
                                </span>
                                <span className="truncate rounded bg-[var(--panel-soft)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
                                  {shortSprintName(sprintName)}
                                </span>
                              </div>
                              <div className="mt-0.5 line-clamp-1 font-semibold text-[var(--text)]">
                                {issue.summary}
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[9.5px] font-bold text-[var(--primary)]">
                                  {getInitials(issue.assignee)}
                                </span>
                                <span className="max-w-[140px] truncate">{issue.assignee}</span>
                              </span>
                            </td>
                            <td className="px-3 py-3">
                              {lastEvt ? (
                                <span className="inline-flex items-center gap-1 rounded-md border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-red-500">
                                  {lastEvt.fromStatus} → {lastEvt.toStatus}
                                </span>
                              ) : (
                                "—"
                              )}
                            </td>
                            <td className="px-3 py-3 text-[var(--text-secondary)]">
                              <div>{lastEvt?.by || "—"}</div>
                              {lastEvt?.at && (
                                <div className="text-[10.5px] text-[var(--muted)]">
                                  {lastEvt.at.slice(0, 10)}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-3 text-center">
                              <span className="rounded-full bg-red-500/15 px-2 py-0.5 font-bold text-red-500">
                                {issue.returnCount}x
                              </span>
                            </td>
                            <td className="px-3 py-3 text-center font-semibold text-blue-500">
                              {issue.storyPoints ?? "—"}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onInspectIssue(issue);
                                  }}
                                  className="rounded-lg border border-[var(--line)] bg-[var(--panel-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                                >
                                  Ver comentarios
                                </button>
                                {issue.browseUrl && (
                                  <a
                                    href={issue.browseUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--panel-soft)] hover:text-[var(--primary)]"
                                    title="Abrir en Jira"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </a>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : agingRows.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                <Hourglass className="mb-2 h-8 w-8 text-emerald-500" />
                <div className="text-sm font-bold text-[var(--text)]">
                  Sin trabajo en progreso estancado
                </div>
                <p className="mt-1 max-w-md text-xs text-[var(--muted)]">
                  No hay ítems activos en In Progress, Waiting for dependency o Inspection en este sprint.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--line)] bg-[var(--panel-soft)] text-[10.5px] font-bold uppercase tracking-wider text-[var(--muted)]">
                      <th className="px-4 py-2.5">Historia</th>
                      <th className="px-3 py-2.5">Responsable</th>
                      <th className="px-3 py-2.5">Estado actual</th>
                      <th className="px-3 py-2.5 text-center">Días sin moverse</th>
                      <th className="px-3 py-2.5 text-center">SP</th>
                      <th className="px-4 py-2.5 text-right">Detalle</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {agingRows.map((issue) => (
                      <tr
                        key={issue.key}
                        onClick={() => onInspectIssue(issue)}
                        className="cursor-pointer transition hover:bg-[var(--card-hover)]"
                      >
                        <td className="max-w-[340px] px-4 py-3">
                          <div className="font-mono text-[11px] font-bold text-[var(--primary)]">
                            {issue.key}
                          </div>
                          <div className="mt-0.5 line-clamp-1 font-semibold text-[var(--text)]">
                            {issue.summary}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-[var(--text-secondary)]">
                          <span className="max-w-[160px] truncate">{issue.assignee}</span>
                        </td>
                        <td className="px-3 py-3">
                          <span className="rounded-md border border-[var(--line)] bg-[var(--panel-soft)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--text-secondary)]">
                            {issue.status}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-center">
                          <span
                            className={cn(
                              "rounded-full px-2.5 py-0.5 font-bold",
                              issue.agingDays >= 5
                                ? "bg-red-500/15 text-red-500"
                                : issue.agingDays >= 3
                                  ? "bg-amber-500/15 text-amber-500"
                                  : "bg-[var(--panel-soft)] text-[var(--text-secondary)]"
                            )}
                          >
                            {issue.agingDays}d
                          </span>
                        </td>
                        <td className="px-3 py-3 text-center font-semibold text-blue-500">
                          {issue.storyPoints ?? "—"}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onInspectIssue(issue);
                            }}
                            className="rounded-lg border border-[var(--line)] bg-[var(--panel-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                          >
                            Inspeccionar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
