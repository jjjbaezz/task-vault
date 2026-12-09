const test = require("node:test");
const assert = require("node:assert/strict");
const {
  DEFAULT_SETTINGS,
  normalizeJiraConfig,
  normalizeSettings,
  updateEnvContent
} = require("../lib/settings");
const {
  buildBoardColumnMap,
  classifyColumnName,
  setColumnStageOverrides
} = require("../lib/jira-metrics");

test("normalizeSettings fills defaults and keeps current values for missing fields", () => {
  const first = normalizeSettings({});
  assert.deepEqual(first, {
    general: { defaultView: "home:my-day" },
    myDay: { staleDays: 3 },
    metrics: { closedSprints: 5, cacheMinutes: 2, columnStages: {} },
    backups: { keep: 30, everyNChanges: 15 },
    notifications: {
      native: true,
      quietHours: { enabled: false, start: "19:00", end: "08:00", weekends: true },
      jira: { enabled: true, returned: true, comments: true, pollMinutes: 5 },
      tasks: { enabled: true, time: "09:00", leadDays: 1, overdue: true }
    }
  });

  const updated = normalizeSettings({ metrics: { closedSprints: 8 } }, first);
  assert.equal(updated.metrics.closedSprints, 8);
  assert.equal(updated.metrics.cacheMinutes, 2);
  assert.equal(updated.backups.keep, 30);
});

test("normalizeSettings clamps numbers and rejects invalid views and stages", () => {
  const clamped = normalizeSettings({
    metrics: { closedSprints: 999, cacheMinutes: -4 },
    backups: { keep: 1, everyNChanges: "abc" }
  });
  assert.equal(clamped.metrics.closedSprints, 20);
  assert.equal(clamped.metrics.cacheMinutes, 0);
  assert.equal(clamped.backups.keep, 5);
  assert.equal(clamped.backups.everyNChanges, DEFAULT_SETTINGS.backups.everyNChanges);

  assert.throws(() => normalizeSettings({ general: { defaultView: "hack" } }), /Invalid default view/);
  assert.throws(
    () => normalizeSettings({ metrics: { columnStages: { Testing: "nope" } } }),
    /Invalid stage/
  );
});

test("column stage overrides are lowercased and 'auto' removes them", () => {
  const withOverride = normalizeSettings({
    metrics: { columnStages: { " Ready For PO ": "qa", Inspection: "qa" } }
  });
  assert.deepEqual(withOverride.metrics.columnStages, { "ready for po": "qa", inspection: "qa" });

  const cleared = normalizeSettings(
    { metrics: { columnStages: { "ready for po": "auto" } } },
    withOverride
  );
  assert.deepEqual(cleared.metrics.columnStages, {});
});

test("classifyColumnName honours manual overrides before keywords", () => {
  try {
    assert.equal(classifyColumnName("Ready for PO"), "todo");
    setColumnStageOverrides({ "ready for po": "qa" });
    assert.equal(classifyColumnName("Ready for PO"), "qa");

    const map = buildBoardColumnMap(
      [{ name: "Ready for PO", statuses: [{ id: "7" }] }],
      [{ id: "7", name: "Pending PO" }]
    );
    assert.deepEqual(map.columns, [
      { name: "Ready for PO", stage: "qa", autoStage: "todo", statuses: ["Pending PO"] }
    ]);
    assert.equal(map.byName["pending po"].stage, "qa");
  } finally {
    setColumnStageOverrides({});
  }
});

test("normalizeJiraConfig validates input and keeps the saved token when none is sent", () => {
  const current = {
    baseUrl: "https://acme.atlassian.net",
    email: "me@acme.com",
    apiToken: "secret",
    boardId: "12"
  };
  const next = normalizeJiraConfig({ baseUrl: "https://other.atlassian.net///", apiToken: "" }, current);
  assert.equal(next.baseUrl, "https://other.atlassian.net");
  assert.equal(next.apiToken, "secret");
  assert.equal(next.email, "me@acme.com");

  assert.throws(() => normalizeJiraConfig({ baseUrl: "ftp://x" }, current), /https/);
  assert.throws(() => normalizeJiraConfig({ boardId: "12a" }, current), /numérico/);
  assert.throws(() => normalizeJiraConfig({ apiToken: 'a"b' }, current), /Invalid characters/);
});

test("updateEnvContent replaces keys in place, keeps the rest and drops empty values", () => {
  const original = [
    "# Jira",
    'export JIRA_BASE_URL="https://old.atlassian.net"',
    "OTHER=keep",
    'export JIRA_BOARD_ID="1"',
    ""
  ].join("\n");
  const next = updateEnvContent(original, {
    JIRA_BASE_URL: "https://new.atlassian.net",
    JIRA_BOARD_ID: "",
    JIRA_EMAIL: "me@acme.com"
  });
  assert.equal(
    next,
    [
      "# Jira",
      'export JIRA_BASE_URL="https://new.atlassian.net"',
      "OTHER=keep",
      'export JIRA_EMAIL="me@acme.com"',
      ""
    ].join("\n")
  );
});

test("'Progress Done' columns count as QA, not Done, unless overridden", () => {
  const { analyzeIssueChangelog } = require("../lib/jira-metrics");
  assert.equal(classifyColumnName("Progress Done"), "qa");
  assert.equal(classifyColumnName("Done"), "done");

  const map = buildBoardColumnMap(
    [
      { name: "In Progress", statuses: [{ id: "1" }] },
      { name: "Progress Done", statuses: [{ id: "2" }] },
      { name: "Done", statuses: [{ id: "3" }] }
    ],
    [
      { id: "1", name: "In Progress" },
      { id: "2", name: "Dev Done" },
      { id: "3", name: "Done" }
    ]
  );
  const waiting = analyzeIssueChangelog(
    { key: "A-1", status: "Dev Done", statusId: "2", issueType: "Story", changelogHistories: [] },
    { boardColumnMap: map }
  );
  assert.equal(waiting.stage, "qa");
  assert.equal(waiting.done, false);

  // Sin tablero, el nombre del estado sigue decidiendo como antes
  const noBoard = analyzeIssueChangelog({ key: "A-2", status: "Closed", changelogHistories: [] });
  assert.equal(noBoard.done, true);

  try {
    setColumnStageOverrides({ "progress done": "done" });
    assert.equal(classifyColumnName("Progress Done"), "done");
  } finally {
    setColumnStageOverrides({});
  }
});
