const test = require("node:test");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs/promises");

const {
  NotificationCenter,
  adfToText,
  dueReminders,
  isQuietTime,
  jiraEvents,
  nextOccurrence,
  normalizeReminder,
  taskDueAlerts
} = require("../lib/notifications");
const { autostartContent, autostartPath } = require("../lib/system");
const { normalizeSettings } = require("../lib/settings");

// Martes 8 de diciembre de 2026 (hora local)
const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute);

test("notification settings have safe defaults and validate times", () => {
  const settings = normalizeSettings({});
  assert.equal(settings.notifications.native, true);
  assert.equal(settings.notifications.jira.pollMinutes, 5);
  assert.equal(settings.notifications.tasks.time, "09:00");

  const updated = normalizeSettings(
    { notifications: { jira: { pollMinutes: 999, comments: false }, quietHours: { enabled: true } } },
    settings
  );
  assert.equal(updated.notifications.jira.pollMinutes, 60);
  assert.equal(updated.notifications.jira.comments, false);
  assert.equal(updated.notifications.jira.returned, true, "los campos no enviados se conservan");
  assert.equal(updated.notifications.quietHours.enabled, true);

  assert.throws(() => normalizeSettings({ notifications: { tasks: { time: "25:00" } } }), /Hora inválida/);
});

test("isQuietTime handles ranges over midnight and weekends", () => {
  const quiet = { enabled: true, start: "19:00", end: "08:00", weekends: true };
  assert.equal(isQuietTime(at(8, 20), quiet), true);
  assert.equal(isQuietTime(at(8, 7, 59), quiet), true);
  assert.equal(isQuietTime(at(8, 8), quiet), false);
  assert.equal(isQuietTime(at(8, 12), quiet), false);
  assert.equal(isQuietTime(at(12, 12), quiet), true, "sábado");
  assert.equal(isQuietTime(at(12, 12), { ...quiet, weekends: false }), false);
  assert.equal(isQuietTime(at(8, 20), { ...quiet, enabled: false }), false);
});

test("recurring reminders fire once per occurrence and only on their days", () => {
  const reminder = normalizeReminder({ title: "Daily", time: "09:25", days: [1, 2, 3, 4, 5] });
  reminder.armedAt = at(7, 18).toISOString(); // creado el lunes por la tarde

  assert.deepEqual(dueReminders([reminder], at(8, 9, 0)), [], "antes de la hora");
  const due = dueReminders([reminder], at(8, 9, 26));
  assert.equal(due.length, 1);
  assert.equal(due[0].late, false);
  assert.equal(due[0].occurrence.getTime(), at(8, 9, 25).getTime());

  reminder.lastFiredAt = due[0].occurrence.toISOString();
  assert.deepEqual(dueReminders([reminder], at(8, 10)), [], "no se repite el mismo día");
  // El sábado no suena: lo único pendiente es la ocurrencia del viernes, que ya llegó tarde.
  const saturday = dueReminders([reminder], at(12, 10));
  assert.equal(saturday.length, 1);
  assert.equal(saturday[0].late, true);
  assert.equal(saturday[0].occurrence.getTime(), at(11, 9, 25).getTime());

  // Si el equipo estuvo apagado y han pasado más de 2 h, se marca como tarde (no se avisa).
  assert.equal(dueReminders([reminder], at(9, 12))[0].late, true);

  assert.equal(nextOccurrence(reminder, at(11, 10)).getTime(), at(14, 9, 25).getTime(), "viernes → lunes");
});

test("a reminder does not fire for a time that passed before it was created or edited", () => {
  const once = normalizeReminder({ title: "Llamar", time: "09:00", date: "2026-12-08" });
  once.armedAt = at(8, 10).toISOString(); // creado después de las 9:00
  assert.deepEqual(dueReminders([once], at(8, 10, 30)), []);

  const edited = normalizeReminder({ time: "11:00" }, once);
  assert.notEqual(edited.armedAt, once.armedAt, "cambiar el horario lo rearma");
  assert.equal(edited.id, once.id);
  assert.throws(() => normalizeReminder({ title: "x", time: "9:00", date: "2026-12-08" }), /Hora inválida/);
  assert.throws(() => normalizeReminder({ title: "x", time: "09:00" }), /necesita fecha/);
});

test("taskDueAlerts warns about upcoming, today and overdue tasks after the configured time", () => {
  const config = { enabled: true, time: "09:00", leadDays: 1, overdue: true };
  const tasks = [
    { id: "a", title: "Mañana", status: "todo", dueDate: "2026-12-09" },
    { id: "b", title: "Hoy", status: "doing", dueDate: "2026-12-08" },
    { id: "c", title: "Atrasada", status: "todo", dueDate: "2026-12-01" },
    { id: "d", title: "Lejos", status: "todo", dueDate: "2026-12-20" },
    { id: "e", title: "Hecha", status: "done", dueDate: "2026-12-08" },
    { id: "f", title: "Sin fecha", status: "todo", dueDate: null }
  ];

  assert.deepEqual(taskDueAlerts(tasks, at(8, 8, 59), config), [], "antes de la hora configurada");

  const alerts = taskDueAlerts(tasks, at(8, 9, 5), config);
  assert.deepEqual(
    alerts.map((alert) => [alert.type, alert.title, alert.dedupeKey]),
    [
      ["task-due", "Vence mañana: Mañana", "task-due:a:2026-12-09:soon"],
      ["task-due", "Vence hoy: Hoy", "task-due:b:2026-12-08:today"],
      ["task-overdue", "Atrasada: Atrasada", "task-overdue:c:2026-12-08"]
    ]
  );
  assert.deepEqual(alerts[0].target, { kind: "task", id: "a" });
  assert.equal(taskDueAlerts(tasks, at(8, 10), { ...config, overdue: false }).length, 2);
  assert.deepEqual(taskDueAlerts(tasks, at(8, 10), { ...config, enabled: false }), []);
});

const ME = { accountId: "me-1", displayName: "Ana Pérez" };

test("jiraEvents reports returns and comments by others since the last check", () => {
  const sinceMs = at(8, 9).getTime();
  const issues = [
    {
      key: "VD-1",
      summary: "Login",
      browseUrl: "https://jira/browse/VD-1",
      returnEvents: [
        { at: at(8, 8).toISOString(), by: "QA", byAccountId: "qa-1", fromStatus: "Testing", toStatus: "Fixing" },
        { at: at(8, 10).toISOString(), by: "QA", byAccountId: "qa-1", fromStatus: "Testing", toStatus: "Fixing" },
        { at: at(8, 11).toISOString(), by: "Ana Pérez", byAccountId: "me-1", fromStatus: "Done", toStatus: "Fixing" }
      ]
    }
  ];
  const comment = (id, hour, authorId, body) => ({
    id,
    created: at(8, hour).toISOString(),
    author: { accountId: authorId, displayName: authorId === "me-1" ? "Ana Pérez" : "Luis QA" },
    body
  });
  const adf = (...content) => ({ type: "doc", content: [{ type: "paragraph", content }] });
  const commentsByKey = new Map([
    [
      "VD-1",
      [
        comment("c1", 10, "qa-1", adf({ type: "text", text: "Falla en iOS 17" })),
        comment("c2", 10, "qa-1", adf({ type: "mention", attrs: { id: "me-1", text: "@Ana" } }, { type: "text", text: " revisa" })),
        comment("c3", 10, "me-1", adf({ type: "text", text: "Lo miro" })),
        comment("c4", 8, "qa-1", adf({ type: "text", text: "Viejo" }))
      ]
    ]
  ]);

  const events = jiraEvents({
    issues,
    commentsByKey,
    user: ME,
    sinceMs,
    config: { returned: true, comments: true }
  });
  assert.deepEqual(
    events.map((event) => [event.type, event.title, event.body]),
    [
      ["jira-returned", "Te devolvieron VD-1", "QA la movió de Testing a Fixing · Login"],
      ["jira-comment", "Luis QA comentó en VD-1", "Falla en iOS 17"],
      ["jira-mention", "Luis QA te mencionó en VD-1", "@Ana revisa"]
    ]
  );
  assert.deepEqual(events[0].target, { kind: "jira", key: "VD-1", url: "https://jira/browse/VD-1" });

  const onlyReturns = jiraEvents({ issues, commentsByKey, user: ME, sinceMs, config: { returned: true, comments: false } });
  assert.equal(onlyReturns.length, 1);
});

test("adfToText flattens Jira documents into readable text", () => {
  const doc = {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Hola" }, { type: "hardBreak" }, { type: "text", text: "mundo" }] },
      { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "uno" }] }] }] }
    ]
  };
  assert.equal(adfToText(doc).replace(/\s+/g, " ").trim(), "Hola mundo uno");
});

test("NotificationCenter dedupes, persists, snoozes and caps history", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "tv-notif-"));
  const file = path.join(dir, "notifications.json");
  const center = new NotificationCenter(file);
  await center.load();

  const first = center.add({ type: "test", title: "Uno", dedupeKey: "k1" });
  assert.ok(first);
  assert.equal(center.add({ type: "test", title: "Uno otra vez", dedupeKey: "k1" }), null);
  assert.equal(center.unreadCount(), 1);

  center.markRead(first.id);
  assert.equal(center.unreadCount(), 0);

  const second = center.add({ type: "reminder", title: "Daily" });
  center.snooze(second.id, at(8, 10));
  assert.equal(center.list().length, 1, "la pospuesta sale de la lista");
  assert.deepEqual(center.releaseSnoozes(at(8, 9, 59)), []);
  const back = center.releaseSnoozes(at(8, 10));
  assert.equal(back.length, 1);
  assert.equal(back[0].title, "Daily");
  assert.equal(back[0].readAt, null);

  await center.save();
  const reloaded = new NotificationCenter(file);
  await reloaded.load();
  assert.equal(reloaded.list().length, 2);
  assert.equal(reloaded.hasKey("k1"), true, "la deduplicación sobrevive a un reinicio");

  for (let i = 0; i < 250; i += 1) reloaded.add({ type: "test", title: `n${i}` });
  assert.equal(reloaded.list().length, 200);
  await fs.rm(dir, { recursive: true, force: true });
});

test("autostart launchers quote paths with spaces for each platform", () => {
  const options = {
    nodePath: "C:\\Program Files\\nodejs\\node.exe",
    serverPath: "C:\\Users\\yo\\Proyecto N\\server.js",
    cwd: "C:\\Users\\yo\\Proyecto N",
    logPath: "C:\\Users\\yo\\Proyecto N\\data\\server.log"
  };
  const vbs = autostartContent({ platform: "win32", ...options });
  assert.match(vbs, /shell\.Run """C:\\Program Files\\nodejs\\node\.exe"" ""C:\\Users\\yo\\Proyecto N\\server\.js""", 0, False/);
  assert.match(vbs, /NO_OPEN/);

  const plist = autostartContent({
    platform: "darwin",
    nodePath: "/usr/local/bin/node",
    serverPath: "/Users/yo/Proyecto N & co/server.js",
    cwd: "/Users/yo/Proyecto N & co",
    logPath: "/Users/yo/Proyecto N & co/data/server.log"
  });
  assert.match(plist, /<string>\/Users\/yo\/Proyecto N &amp; co\/server\.js<\/string>/);
  assert.match(plist, /<key>RunAtLoad<\/key><true\/>/);

  assert.match(autostartPath({ platform: "darwin", home: "/Users/yo" }), /LaunchAgents[\\/]com\.taskvault\.local\.plist$/);
  assert.match(autostartPath({ platform: "win32", appData: "C:\\AppData" }), /Startup[\\/]Task Vault Local\.vbs$/);
});

test("normalizeReminder preserves optional jiraIssueKey normalized in uppercase", () => {
  const created = normalizeReminder({
    title: "Seguimiento · VD-99",
    date: "2026-12-15",
    time: "09:00",
    days: [],
    jiraIssueKey: " vd-99 "
  });
  assert.equal(created.jiraIssueKey, "VD-99");

  const updated = normalizeReminder({ title: "Seguimiento actualizado" }, created);
  assert.equal(updated.jiraIssueKey, "VD-99");
});
