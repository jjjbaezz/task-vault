import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type {
  JiraIssue,
  JiraTransition,
  JiraUser,
  Task,
  TaskPriority,
  TaskStatus,
  VaultType
} from "../types";

export const DEFAULT_QUICK_TRANSITION_STATUS = "Progress Done";

export function isJiraIssueMine(
  issue: Pick<JiraIssue, "assignee" | "assigneeAccountId">,
  user: JiraUser | null | undefined
): boolean | null {
  if (!user || (!user.accountId && !user.displayName)) return null;
  const unassigned = !issue.assignee || issue.assignee === "Sin asignar";
  if (unassigned && !issue.assigneeAccountId) return false;
  if (user.accountId && issue.assigneeAccountId) {
    return issue.assigneeAccountId === user.accountId;
  }
  if (user.displayName && issue.assignee) {
    return issue.assignee.trim().toLowerCase() === user.displayName.trim().toLowerCase();
  }
  return false;
}

export function normalizeStatusLabel(value: string | null | undefined): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function findMatchingTransition(
  transitions: JiraTransition[],
  targetStatus: string
): JiraTransition | null {
  const target = normalizeStatusLabel(targetStatus);
  if (!target) return null;
  return (
    transitions.find((item) => normalizeStatusLabel(item.toStatus) === target) ||
    transitions.find((item) => normalizeStatusLabel(item.name) === target) ||
    null
  );
}

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "Pendiente",
  doing: "En curso",
  blocked: "Bloqueada",
  done: "Hecha"
};

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  urgent: "Urgente",
  high: "Alta",
  medium: "Media",
  low: "Baja"
};

export const VAULT_TYPE_LABELS: Record<VaultType, string> = {
  link: "Enlace",
  runbook: "Pasos",
  command: "Comando",
  note: "Nota"
};

export function todayString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseIsoDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day);
}

export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatDueDateLabel(value: string | null | undefined): string {
  if (!value) return "Sin fecha";
  const parsed = parseIsoDate(value);
  if (!parsed) return value;
  return parsed.toLocaleDateString("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    weekday: "short"
  });
}

export function formatShortDate(value: string | null | undefined): string {
  if (!value) return "Sin fecha";
  const parsed = parseIsoDate(value);
  if (!parsed) return value;
  if (value.slice(0, 10) === todayString()) return "Hoy";
  return parsed.toLocaleDateString("es-ES", {
    day: "2-digit",
    month: "short"
  });
}

export function businessMsBetween(startMs: number, endMs: number): number {
  if (endMs <= startMs) return 0;
  let total = 0;
  let cursor = new Date(startMs);
  cursor.setHours(0, 0, 0, 0);

  while (cursor.getTime() < endMs) {
    const dayStart = cursor.getTime();
    const next = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1);
    const dayEnd = next.getTime();
    const dow = cursor.getDay();
    if (dow !== 0 && dow !== 6) {
      const segStart = Math.max(startMs, dayStart);
      const segEnd = Math.min(endMs, dayEnd);
      if (segEnd > segStart) total += segEnd - segStart;
    }
    cursor = next;
  }
  return total;
}

export function daysRemaining(
  endDate: string | null | undefined,
  nowMs = Date.now()
): number | null {
  if (!endDate) return null;
  const target = new Date(endDate).getTime();
  if (Number.isNaN(target)) return null;
  const businessMs = businessMsBetween(nowMs, target);
  return Math.max(0, Math.ceil(businessMs / (1000 * 60 * 60 * 24)));
}

export function formatSprintDaysTooltip(endDate: string | null | undefined): string {
  if (!endDate) return "Días hábiles restantes (lun–vie)";
  const parsed = new Date(endDate);
  if (Number.isNaN(parsed.getTime())) return "Días hábiles restantes (lun–vie)";
  const dateLabel = parsed.toLocaleDateString("es-ES", {
    weekday: "short",
    day: "2-digit",
    month: "short"
  });
  return `Días hábiles restantes (lun–vie) · cierra ${dateLabel}`;
}

export function getInitials(name: string | null | undefined): string {
  if (!name || name === "Sin asignar") return "?";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function getTaskPriorityRank(priority: string): number {
  return ({ urgent: 0, high: 1, medium: 2, low: 3 } as Record<string, number>)[priority] ?? 4;
}

export function getTaskPrioritySignal(priority: string): "high" | "medium" | "low" | "unknown" {
  if (priority === "urgent" || priority === "high") return "high";
  if (priority === "medium") return "medium";
  if (priority === "low") return "low";
  return "unknown";
}

export function getJiraPriorityRank(priority: string | null | undefined): number {
  const value = (priority || "").toLowerCase();
  if (["must", "highest", "critical", "blocker", "alta"].includes(value)) return 0;
  if (["high", "major"].includes(value)) return 1;
  if (["medium", "media"].includes(value)) return 2;
  if (["low", "bajo", "minor", "lowest"].includes(value)) return 3;
  return 4;
}

export function getJiraPrioritySignal(priority: string | null | undefined): "high" | "medium" | "low" | "unknown" {
  const rank = getJiraPriorityRank(priority);
  if (rank <= 1) return "high";
  if (rank === 2) return "medium";
  if (rank === 3) return "low";
  return "unknown";
}

export function getJiraTypeCategory(issueType: string | null | undefined): "bug" | "story" | "task" | "other" {
  const value = (issueType || "").toLowerCase();
  if (value.includes("bug") || value.includes("defecto")) return "bug";
  if (value.includes("story") || value.includes("historia")) return "story";
  if (value.includes("task") || value.includes("tarea")) return "task";
  return "other";
}

export function getJiraStatusCategory(status: string | null | undefined): "done" | "progress" | "waiting" | "todo" {
  const value = (status || "").toLowerCase();
  if (["done", "closed", "resolved", "completado", "terminado"].some((k) => value.includes(k))) {
    return "done";
  }
  if (["progress", "fixing", "review", "testing", "curso"].some((k) => value.includes(k))) {
    return "progress";
  }
  if (["waiting", "blocked", "dependency", "bloqueado", "espera"].some((k) => value.includes(k))) {
    return "waiting";
  }
  return "todo";
}

export function getStoryPointsValue(storyPoints: number | string | null | undefined): number | null {
  if (storyPoints === null || storyPoints === undefined || storyPoints === "") return null;
  const parsed = Number(storyPoints);
  return Number.isFinite(parsed) ? parsed : null;
}

// Mismo orden que "Mi sprint" en Mi día: primero lo que está en desarrollo.
const JIRA_STAGE_ORDER: Record<string, number> = { dev: 0, qa: 1, blocked: 2, todo: 3, done: 4 };
const STATUS_CATEGORY_STAGE = { progress: "dev", waiting: "blocked", todo: "todo", done: "done" } as const;

/** Grupo de estado de una historia: dev, qa, blocked, todo o done. */
export function getJiraIssueStage(issue: JiraIssue): string {
  const stage = issue.stage || STATUS_CATEGORY_STAGE[getJiraStatusCategory(issue.status)];
  return stage in JIRA_STAGE_ORDER ? stage : "todo";
}

function jiraStageRank(issue: JiraIssue): number {
  return JIRA_STAGE_ORDER[getJiraIssueStage(issue)];
}

export function sortJiraIssues(issues: JiraIssue[]): JiraIssue[] {
  return [...issues].sort((a, b) => {
    const stage = jiraStageRank(a) - jiraStageRank(b);
    if (stage !== 0) return stage;
    const prio = getJiraPriorityRank(a.priority) - getJiraPriorityRank(b.priority);
    if (prio !== 0) return prio;
    const ptsA = getStoryPointsValue(a.storyPoints);
    const ptsB = getStoryPointsValue(b.storyPoints);
    if (ptsA !== ptsB) {
      if (ptsA === null) return 1;
      if (ptsB === null) return -1;
      return ptsB - ptsA;
    }
    return (b.updated || "").localeCompare(a.updated || "");
  });
}

export function sortTasks(tasks: Task[]): Task[] {
  const today = todayString();
  return [...tasks].sort((a, b) => {
    const overdueA = a.status !== "done" && a.dueDate && a.dueDate < today ? 0 : 1;
    const overdueB = b.status !== "done" && b.dueDate && b.dueDate < today ? 0 : 1;
    if (overdueA !== overdueB) return overdueA - overdueB;
    const prio = getTaskPriorityRank(a.priority) - getTaskPriorityRank(b.priority);
    if (prio !== 0) return prio;
    const dueA = a.dueDate || "9999-12-31";
    const dueB = b.dueDate || "9999-12-31";
    if (dueA !== dueB) return dueA < dueB ? -1 : 1;
    return (a.createdAt || "").localeCompare(b.createdAt || "");
  });
}

export function parseTags(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function extractPlaceholders(template: string): string[] {
  const matches = template.match(/\{\{([a-zA-Z0-9_-]+)\}\}/g) || [];
  return [...new Set(matches.map((item) => item.slice(2, -2)))];
}

export function escapeHtml(text: unknown): string {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function safeUrl(href: unknown): string | null {
  if (typeof href !== "string") return null;
  const trimmed = href.trim();
  if (/^https?:\/\//i.test(trimmed) || /^mailto:/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

interface AdfNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type?: string; attrs?: Record<string, unknown> }>;
  content?: AdfNode[];
}

function renderAdfNode(node: AdfNode | null | undefined): string {
  if (!node || typeof node !== "object") return "";
  if (node.type === "text") {
    let html = escapeHtml(node.text || "");
    const marks = Array.isArray(node.marks) ? node.marks : [];
    for (const mark of marks) {
      if (mark.type === "strong") html = `<strong>${html}</strong>`;
      else if (mark.type === "em") html = `<em>${html}</em>`;
      else if (mark.type === "code") html = `<code>${html}</code>`;
      else if (mark.type === "strike") html = `<s>${html}</s>`;
      else if (mark.type === "link") {
        const href = safeUrl(mark.attrs?.href);
        if (href) {
          html = `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${html}</a>`;
        }
      }
    }
    return html;
  }
  if (node.type === "hardBreak") return "<br />";
  if (node.type === "mention") return `<strong>${escapeHtml(node.attrs?.text || "@usuario")}</strong>`;
  if (node.type === "inlineCard") {
    const href = safeUrl(node.attrs?.url);
    return href
      ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(href)}</a>`
      : "";
  }

  const inner = (node.content || []).map(renderAdfNode).join("");
  if (node.type === "paragraph") return inner.trim() ? `<p>${inner}</p>` : "";
  if (node.type === "heading") {
    const level = Math.min(4, Math.max(1, Number(node.attrs?.level) || 3));
    return `<h${level}>${inner}</h${level}>`;
  }
  if (node.type === "bulletList") return `<ul>${inner}</ul>`;
  if (node.type === "orderedList") return `<ol>${inner}</ol>`;
  if (node.type === "listItem") return `<li>${inner}</li>`;
  if (node.type === "codeBlock") return `<pre><code>${inner}</code></pre>`;
  if (node.type === "blockquote") return `<blockquote>${inner}</blockquote>`;
  if (node.type === "rule") return "<hr />";
  return inner;
}

export function adfToHtml(value: unknown): string {
  if (!value) return `<p class="opacity-60">Sin descripción.</p>`;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return `<p class="opacity-60">Sin descripción.</p>`;
    return trimmed
      .split(/\n{2,}/)
      .map((para) => `<p>${escapeHtml(para).replaceAll("\n", "<br />")}</p>`)
      .join("");
  }
  if (typeof value !== "object") {
    return `<p class="opacity-60">Sin descripción.</p>`;
  }
  const rendered = renderAdfNode(value as AdfNode).trim();
  return rendered || `<p class="opacity-60">Sin descripción.</p>`;
}
