import type {
  AppSettings,
  BoardColumnInfo,
  JiraConnectionInfo,
  JiraConnectionInput,
  JiraConnectionTestResult,
  JiraIssue,
  JiraIssueDetail,
  JiraMetricsPayload,
  JiraSprint,
  JiraUser,
  LocalDataResponse,
  SettingsResponse,
  Task,
  VaultEntry
} from "../types";

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const payload = (await response.json()) as { error?: string };
      if (payload.error) message = payload.error;
    } catch {}
    throw new Error(message);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const api = {
  getData: () => request<LocalDataResponse>("/api/data"),

  createTask: (payload: Partial<Task>) =>
    request<Task>("/api/tasks", { method: "POST", body: JSON.stringify(payload) }),
  updateTask: (id: string, payload: Partial<Task>) =>
    request<Task>(`/api/tasks/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(payload)
    }),
  deleteTask: (id: string) =>
    request<void>(`/api/tasks/${encodeURIComponent(id)}`, { method: "DELETE" }),

  createVault: (payload: Partial<VaultEntry>) =>
    request<VaultEntry>("/api/vault", { method: "POST", body: JSON.stringify(payload) }),
  updateVault: (id: string, payload: Partial<VaultEntry>) =>
    request<VaultEntry>(`/api/vault/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(payload)
    }),
  deleteVault: (id: string) =>
    request<void>(`/api/vault/${encodeURIComponent(id)}`, { method: "DELETE" }),

  importData: (rawJson: string) =>
    request<{ ok: boolean }>("/api/import", { method: "POST", body: rawJson }),

  getJiraSprints: () => request<{ sprints: JiraSprint[] }>("/api/jira/sprints"),

  getJiraSprint: (sprintId?: number | null) =>
    request<{ sprint: JiraSprint | null; issues: JiraIssue[]; user: JiraUser | null }>(
      sprintId ? `/api/jira/sprint?sprintId=${encodeURIComponent(String(sprintId))}` : "/api/jira/sprint"
    ),

  getJiraIssue: (key: string) =>
    request<JiraIssueDetail>(`/api/jira/issue/${encodeURIComponent(key)}`),

  getJiraMetrics: (refresh = false) =>
    request<JiraMetricsPayload>(refresh ? "/api/jira/metrics?refresh=1" : "/api/jira/metrics"),

  getSettings: () => request<SettingsResponse>("/api/settings"),
  updateSettings: (payload: Partial<AppSettings>) =>
    request<SettingsResponse>("/api/settings", { method: "PUT", body: JSON.stringify(payload) }),
  updateJiraConnection: (payload: JiraConnectionInput) =>
    request<{ jira: JiraConnectionInfo }>("/api/settings/jira", {
      method: "PUT",
      body: JSON.stringify(payload)
    }),
  testJiraConnection: (payload: JiraConnectionInput) =>
    request<JiraConnectionTestResult>("/api/settings/jira/test", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  getBoardColumns: () => request<{ columns: BoardColumnInfo[] }>("/api/jira/board-columns")
};
