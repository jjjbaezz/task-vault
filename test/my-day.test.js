const test = require("node:test");
const assert = require("node:assert/strict");
const {
  buildJiraDay,
  buildStandup,
  businessDaysRemaining,
  isTaskForToday,
  previousWorkdayStart
} = require("../lib/my-day");

const ME = { accountId: "me-1", displayName: "Ana Pérez" };

function issue(overrides) {
  return {
    key: "VD-1",
    summary: "Historia",
    status: "In Progress",
    stage: "dev",
    done: false,
    issueType: "Story",
    priority: "Medium",
    storyPoints: 3,
    assignee: "Ana Pérez",
    assigneeAccountId: "me-1",
    returnEvents: [],
    agingDays: 0,
    statusChanges: [],
    ...overrides
  };
}

// Fechas locales (el servidor corre en la máquina del usuario)
const TUESDAY_10AM = new Date(2026, 11, 8, 10, 0); // martes 8 dic 2026
const MONDAY_9AM = new Date(2026, 11, 7, 9, 0);

test("previousWorkdayStart skips weekends", () => {
  assert.deepEqual(previousWorkdayStart(TUESDAY_10AM), new Date(2026, 11, 7, 0, 0));
  assert.deepEqual(previousWorkdayStart(MONDAY_9AM), new Date(2026, 11, 4, 0, 0)); // viernes
});

test("businessDaysRemaining excludes Saturdays and Sundays", () => {
  const friday10am = new Date(2026, 11, 11, 10, 0); // viernes 11 dic 2026
  const saturday10am = new Date(2026, 11, 12, 10, 0); // sábado 12 dic 2026
  const sunday18pm = new Date(2026, 11, 13, 18, 0); // domingo 13 dic 2026
  const monday10am = new Date(2026, 11, 14, 10, 0); // lunes 14 dic 2026
  const tuesday17pm = new Date(2026, 11, 15, 17, 0); // martes 15 dic 2026

  // Viernes 10:00 -> lunes 10:00: 14h vie + 10h lun = 24h => 1 día hábil (no 3 calendario)
  assert.equal(businessDaysRemaining(monday10am.toISOString(), friday10am), 1);
  // Viernes 10:00 -> martes 17:00: 14h vie + 24h lun + 17h mar = 55h => 3 días hábiles
  assert.equal(businessDaysRemaining(tuesday17pm.toISOString(), friday10am), 3);
  // Sábado 10:00 -> martes 17:00: solo lun + mar = 41h => 2 días hábiles
  assert.equal(businessDaysRemaining(tuesday17pm.toISOString(), saturday10am), 2);
  // Sábado 10:00 -> domingo 18:00: solo fin de semana => 0 días hábiles
  assert.equal(businessDaysRemaining(sunday18pm.toISOString(), saturday10am), 0);
  // Ya vencido o sin fecha
  assert.equal(businessDaysRemaining(friday10am.toISOString(), monday10am), 0);
  assert.equal(businessDaysRemaining(null, friday10am), null);
});

test("buildJiraDay keeps only my issues and ranks attention: returned > blocked > stale", () => {
  const sprint = {
    id: 9,
    name: "Sprint 9",
    state: "active",
    startDate: new Date(2026, 11, 1).toISOString(),
    endDate: new Date(2026, 11, 12).toISOString()
  };
  const issues = [
    issue({ key: "VD-1", agingDays: 1 }),
    issue({ key: "VD-2", agingDays: 5 }),
    issue({ key: "VD-3", stage: "blocked", status: "Waiting for dependency", agingDays: 4 }),
    issue({ key: "VD-6", stage: "blocked", status: "Waiting for dependency", agingDays: 1 }),
    issue({
      key: "VD-4",
      agingDays: 1,
      returnEvents: [
        {
          fromStatus: "Inspection",
          toStatus: "In Progress",
          by: "QA Bot",
          at: new Date(2026, 11, 7, 15).toISOString()
        }
      ]
    }),
    issue({ key: "VD-5", stage: "done", done: true, status: "Done", storyPoints: 5 }),
    issue({ key: "VD-9", assignee: "Otra Persona", assigneeAccountId: "other", agingDays: 9 })
  ];

  const day = buildJiraDay({ sprint, issues, user: ME, staleDays: 3, now: TUESDAY_10AM });

  assert.equal(day.sprint.daysLeft, 4);
  assert.deepEqual(
    day.attention.map((a) => [a.kind, a.issue.key]),
    [
      ["returned", "VD-4"],
      ["blocked", "VD-3"],
      ["stale", "VD-2"]
    ]
  );
  assert.equal(day.attention[0].detail, "Devuelta de Inspection a In Progress por QA Bot");
  assert.equal(day.attention[0].issue.statusChanges, undefined);
  assert.equal(day.attention[1].detail, "Bloqueada en Waiting for dependency");
  assert.deepEqual(day.stageCounts, { todo: 0, dev: 3, blocked: 2, qa: 0 });
  assert.equal(day.progress.totalCount, 6);
  assert.equal(day.progress.completedPoints, 5);
  assert.deepEqual(
    day.openIssues.map((i) => i.key),
    ["VD-2", "VD-1", "VD-4", "VD-3", "VD-6"]
  );
});

test("buildJiraDay separates storiesProgress from overall progress", () => {
  const sprint = {
    id: 12,
    name: "Sprint 12",
    state: "active",
    startDate: new Date(2026, 11, 1).toISOString(),
    endDate: new Date(2026, 11, 15).toISOString()
  };
  const issues = [
    issue({ key: "VD-1", issueType: "Story", storyPoints: 5, done: true, stage: "done" }),
    issue({ key: "VD-2", issueType: "Historia", storyPoints: 3, done: false, stage: "dev" }),
    issue({ key: "VD-3", issueType: "Bug", storyPoints: 2, done: false, stage: "dev" }),
    issue({ key: "VD-4", issueType: "Sub-task", storyPoints: 1, done: true, stage: "done" })
  ];

  const day = buildJiraDay({ sprint, issues, user: ME, now: TUESDAY_10AM });
  assert.deepEqual(day.progress, {
    totalCount: 4,
    completedCount: 2,
    totalPoints: 11,
    completedPoints: 6,
    pointsCompletionRate: 55
  });
  assert.deepEqual(day.storiesProgress, {
    totalCount: 2,
    completedCount: 1,
    totalPoints: 8,
    completedPoints: 5,
    pointsCompletionRate: 63
  });
});

test("buildJiraDay ignores returns from previous sprints and handles no active sprint", () => {
  const sprint = { id: 1, name: "S", state: "active", startDate: new Date(2026, 11, 1).toISOString() };
  const old = issue({
    key: "VD-7",
    agingDays: 0,
    returnEvents: [{ fromStatus: "QA", toStatus: "Dev", by: "x", at: new Date(2026, 10, 20).toISOString() }]
  });
  assert.equal(buildJiraDay({ sprint, issues: [old], user: ME, now: TUESDAY_10AM }).attention.length, 0);
  assert.deepEqual(buildJiraDay({ sprint: null, issues: [], user: ME }).attention, []);
});

test("isTaskForToday matches the Hoy view plus tasks in progress", () => {
  const today = "2026-12-08";
  assert.equal(isTaskForToday({ status: "todo", dueDate: "2026-12-08" }, today), true);
  assert.equal(isTaskForToday({ status: "todo", dueDate: "2026-12-01" }, today), true);
  assert.equal(isTaskForToday({ status: "todo", dueDate: "2026-12-09" }, today), false);
  assert.equal(isTaskForToday({ status: "todo", dueDate: null, priority: "urgent" }, today), true);
  assert.equal(isTaskForToday({ status: "doing", dueDate: "2026-12-20" }, today), true);
  assert.equal(isTaskForToday({ status: "done", dueDate: "2026-12-08" }, today), false);
});

test("buildStandup lists my own moves since the previous workday, today's work and blockers", () => {
  const myIssues = [
    issue({
      key: "VD-10",
      summary: "Login",
      stage: "done",
      done: true,
      statusChanges: [
        { at: new Date(2026, 11, 7, 11).toISOString(), byAccountId: "me-1", toStatus: "Inspection", toStage: "qa" },
        { at: new Date(2026, 11, 7, 16).toISOString(), byAccountId: "me-1", toStatus: "Done", toStage: "done" }
      ]
    }),
    issue({
      key: "VD-11",
      summary: "Pagos",
      statusChanges: [
        // movimiento de otra persona: no va en mi standup
        { at: new Date(2026, 11, 7, 12).toISOString(), byAccountId: "qa-1", toStatus: "In Progress", toStage: "dev" }
      ]
    }),
    issue({
      key: "VD-12",
      summary: "Reportes",
      statusChanges: [
        // antes del día hábil anterior: fuera de la ventana
        { at: new Date(2026, 11, 4, 12).toISOString(), byAccountId: "me-1", toStatus: "In Progress", toStage: "dev" }
      ]
    }),
    issue({ key: "VD-13", summary: "API", stage: "blocked", status: "Waiting for dependency" })
  ];
  const tasks = [
    { title: "Responder soporte", status: "done", completedAt: new Date(2026, 11, 7, 18).toISOString() },
    { title: "Revisar despliegue", status: "todo", dueDate: "2026-12-08", priority: "high" },
    { title: "Pedir accesos", status: "blocked", dueDate: null, priority: "low" }
  ];

  const standup = buildStandup({ tasks, myIssues, user: ME, now: TUESDAY_10AM });

  assert.equal(standup.sinceLabel, "Ayer");
  const brief = (items) => items.map((item) => [item.kind, item.key, item.title, item.status, item.stage]);
  assert.deepEqual(brief(standup.yesterday), [
    ["issue", "VD-10", "Login", "Done", "done"],
    ["task", null, "Responder soporte", null, "done"]
  ]);
  assert.deepEqual(brief(standup.today), [
    ["issue", "VD-11", "Pagos", "In Progress", "dev"],
    ["issue", "VD-12", "Reportes", "In Progress", "dev"],
    ["task", null, "Revisar despliegue", null, "todo"]
  ]);
  assert.deepEqual(brief(standup.blockers), [
    ["issue", "VD-13", "API", "Waiting for dependency", "blocked"],
    ["task", null, "Pedir accesos", null, "blocked"]
  ]);
  assert.equal(
    standup.text,
    [
      "Ayer:",
      "- Completé VD-10 · Login",
      "- Completé: Responder soporte",
      "Hoy:",
      "- VD-11 · Pagos",
      "- VD-12 · Reportes",
      "- Revisar despliegue",
      "Bloqueos:",
      "- VD-13 · API (Waiting for dependency)",
      "- Pedir accesos"
    ].join("\n")
  );
});

test("buildStandup on Monday looks back to Friday and works without Jira", () => {
  const standup = buildStandup({ tasks: [], myIssues: [], user: null, now: MONDAY_9AM });
  assert.equal(standup.sinceLabel, "Desde el viernes");
  assert.equal(standup.text, "Desde el viernes:\n- Sin novedades\nHoy:\n- Sin novedades\nBloqueos:\n- Ninguno");
});

test("flagged issues appear in attention and standup blockers even while in dev", () => {
  const sprint = {
    id: 14,
    name: "Sprint 14",
    state: "active",
    startDate: new Date(2026, 11, 1).toISOString(),
    endDate: new Date(2026, 11, 15).toISOString()
  };
  const flaggedIssue = issue({
    key: "VD-20",
    summary: "Integrar pasarela",
    stage: "dev",
    status: "In Progress",
    flagged: true,
    agingDays: 0
  });
  const day = buildJiraDay({ sprint, issues: [flaggedIssue], user: ME, now: TUESDAY_10AM });
  assert.equal(day.attention.length, 1);
  assert.equal(day.attention[0].kind, "blocked");
  assert.equal(day.attention[0].detail, "Con impedimento en In Progress");

  const standup = buildStandup({ tasks: [], myIssues: [flaggedIssue], user: ME, now: TUESDAY_10AM });
  assert.equal(standup.blockers.length, 1);
  assert.equal(standup.blockers[0].key, "VD-20");
  assert.equal(standup.blockers[0].status, "In Progress · Impedimento");
});
