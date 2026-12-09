export type TaskPriority = "urgent" | "high" | "medium" | "low";
export type TaskStatus = "todo" | "doing" | "blocked" | "done";
export type VaultType = "link" | "access" | "runbook" | "command" | "note";

export interface Task {
  id: string;
  title: string;
  notes: string;
  priority: TaskPriority;
  status: TaskStatus;
  dueDate: string | null;
  project: string;
  tags: string[];
  workType: string;
  jiraIssueKey: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface VaultEntry {
  id: string;
  title: string;
  type: VaultType;
  content: string;
  tags: string[];
  favorite: boolean;
  meta: {
    url?: string;
    username?: string;
  };
  lastUsedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface LocalDataResponse {
  version: number;
  tasks: Task[];
  vault: VaultEntry[];
  tags: string[];
}

export interface JiraUser {
  accountId: string | null;
  displayName: string | null;
  email?: string | null;
  emailAddress?: string | null;
}

export interface JiraSprint {
  id: number;
  name: string;
  state: "active" | "closed" | "future" | string;
  startDate: string | null;
  endDate: string | null;
}

export interface JiraIssue {
  key: string;
  summary: string;
  status: string;
  issueType: string;
  assignee: string;
  assigneeAccountId?: string | null;
  priority: string;
  storyPoints: number | null;
  updated: string | null;
  browseUrl: string | null;
}

export interface JiraComment {
  id: string;
  author: string;
  created: string;
  body: unknown;
}

export interface JiraIssueDetail extends JiraIssue {
  labels: string[];
  description: unknown;
  comments: JiraComment[];
}

export interface JiraReturnEvent {
  fromStatus: string;
  toStatus: string;
  fromStage: string;
  toStage: string;
  at: string;
  by: string;
}

export interface JiraAnalyzedIssue extends JiraIssue {
  stage: "todo" | "dev" | "blocked" | "qa" | "done" | string;
  done: boolean;
  returnCount: number;
  returnEvents: JiraReturnEvent[];
  reachedQaOrDone: boolean;
  devDays: number;
  qaDays: number;
  blockedDays: number;
  cycleTimeDays: number | null;
  agingDays: number;
  carryOver: boolean;
}

export interface JiraAssigneeOption {
  key: string;
  displayName: string;
  accountId: string | null;
}

export interface MetricsBucket {
  name: string;
  count: number;
  points: number;
  done?: boolean;
}

export interface SprintSummaryMetrics {
  totalCount: number;
  completedCount: number;
  remainingCount: number;
  totalPoints: number;
  completedPoints: number;
  remainingPoints: number;
  completionRate: number;
  pointsCompletionRate: number;
  totalBugs: number;
  openBugs: number;
  returnedIssuesCount: number;
  totalReturnEvents: number;
  firstTimeRightRate: number;
  ftrEligible: number;
  carryOverCount: number;
  carryOverPoints: number;
  avgCycleTimeDays: number;
  avgDevDays: number;
  avgQaDays: number;
  avgBlockedDays: number;
  byStatus: MetricsBucket[];
  byType: MetricsBucket[];
}

export interface SprintHistoryEntry {
  sprint: JiraSprint;
  issues: JiraAnalyzedIssue[];
  team: SprintSummaryMetrics;
  me: SprintSummaryMetrics;
}

export interface JiraMetricsPayload {
  generatedAt: string;
  boardColumns: string[];
  user: JiraUser | null;
  assignees: JiraAssigneeOption[];
  active: SprintHistoryEntry | null;
  history: SprintHistoryEntry[];
}

export type ViewKey =
  | "tasks:operational-today"
  | "tasks:operational-overdue"
  | "tasks:operational-priority"
  | "tasks:operational-all"
  | "tasks:operational-done"
  | "jira:sprint"
  | "jira:metrics"
  | "vault:all"
  | "vault:favorites"
  | "vault:link"
  | "vault:access"
  | "vault:runbook"
  | "vault:command"
  | "vault:note";

export type Selection =
  | { kind: "task"; id: string | null }
  | { kind: "vault"; id: string | null }
  | { kind: "jira"; id: string };

export interface ToastItem {
  id: string;
  message: string;
  variant: "info" | "success" | "error";
}
