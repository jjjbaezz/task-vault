import type {
  AppNotification,
  AppSettings,
  AppSettingsUpdate,
  AutostartInfo,
  NotificationStatus,
  NotificationsResponse,
  Reminder,
  ReminderInput,
  BoardColumnInfo,
  JiraConnectionInfo,
  JiraConnectionInput,
  JiraBoardSearchResult,
  JiraComment,
  JiraConnectionTestResult,
  JiraFlagResult,
  JiraIssue,
  JiraIssueDetail,
  JiraMetricsPayload,
  JiraPrivateNote,
  JiraSprint,
  JiraTransition,
  JiraTransitionResult,
  JiraUser,
  LocalDataResponse,
  MyDayResponse,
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

  getJiraIssueTransitions: (key: string) =>
    request<{ key: string; transitions: JiraTransition[] }>(
      `/api/jira/issue/${encodeURIComponent(key)}/transitions`
    ),

  transitionJiraIssue: (key: string, transitionId: string) =>
    request<JiraTransitionResult>(
      `/api/jira/issue/${encodeURIComponent(key)}/transition`,
      { method: "POST", body: JSON.stringify({ transitionId }) }
    ),

  addJiraComment: (key: string, body: string) =>
    request<JiraComment>(
      `/api/jira/issue/${encodeURIComponent(key)}/comment`,
      { method: "POST", body: JSON.stringify({ body }) }
    ),

  setJiraIssueFlag: (key: string, flagged: boolean, reason?: string) =>
    request<JiraFlagResult>(
      `/api/jira/issue/${encodeURIComponent(key)}/flag`,
      { method: "POST", body: JSON.stringify({ flagged, reason: reason || "" }) }
    ),

  saveJiraPrivateNote: (key: string, content: string) =>
    request<{ key: string; note: JiraPrivateNote | null }>(
      `/api/jira-notes/${encodeURIComponent(key)}`,
      { method: "PUT", body: JSON.stringify({ content }) }
    ),

  getJiraMetrics: (refresh = false) =>
    request<JiraMetricsPayload>(refresh ? "/api/jira/metrics?refresh=1" : "/api/jira/metrics"),

  getMyDay: (refresh = false) =>
    request<MyDayResponse>(refresh ? "/api/my-day?refresh=1" : "/api/my-day"),

  getSettings: () => request<SettingsResponse>("/api/settings"),
  updateSettings: (payload: AppSettingsUpdate) =>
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
  searchJiraBoards: (query: string) =>
    request<{ boards: JiraBoardSearchResult[] }>(`/api/jira/boards?query=${encodeURIComponent(query)}`),
  getBoardColumns: () => request<{ columns: BoardColumnInfo[] }>("/api/jira/board-columns"),

  getNotifications: () => request<NotificationsResponse>("/api/notifications"),
  getNotificationStatus: () => request<NotificationStatus>("/api/notifications/status"),
  markNotificationRead: (id: string) =>
    request<AppNotification>(`/api/notifications/${encodeURIComponent(id)}/read`, { method: "POST" }),
  markAllNotificationsRead: () =>
    request<NotificationsResponse>("/api/notifications/read-all", { method: "POST" }),
  clearNotifications: () => request<NotificationsResponse>("/api/notifications", { method: "DELETE" }),
  snoozeNotification: (id: string, minutes: number) =>
    request<NotificationsResponse>(`/api/notifications/${encodeURIComponent(id)}/snooze`, {
      method: "POST",
      body: JSON.stringify({ minutes })
    }),
  testNotification: (channel: "app" | "native") =>
    request<{ ok: boolean; error?: string }>("/api/notifications/test", {
      method: "POST",
      body: JSON.stringify({ channel })
    }),

  getReminders: () => request<{ reminders: Reminder[] }>("/api/reminders"),
  createReminder: (payload: ReminderInput) =>
    request<Reminder>("/api/reminders", { method: "POST", body: JSON.stringify(payload) }),
  updateReminder: (id: string, payload: Partial<ReminderInput>) =>
    request<Reminder>(`/api/reminders/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(payload)
    }),
  deleteReminder: (id: string) =>
    request<void>(`/api/reminders/${encodeURIComponent(id)}`, { method: "DELETE" }),

  setAutostart: (enabled: boolean) =>
    request<AutostartInfo>("/api/system/autostart", { method: "PUT", body: JSON.stringify({ enabled }) })
};
