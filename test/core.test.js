const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const { applyPlaceholders, extractPlaceholders, sortTasks } = require("../lib/core");
const {
  createBackup,
  normalizeJiraIssueKey,
  normalizeJiraNotes,
  normalizeTask,
  normalizeVaultEntry,
  readData,
  writeDataAtomic
} = require("../lib/store");
const {
  analyzeIssueChangelog,
  buildBoardColumnMap,
  buildSprintMetricsPayload,
  findCustomFieldIds,
  findMatchingTransition,
  isFlaggedFieldValue,
  mapJiraTransitions,
  textToAdf
} = require("../lib/jira-metrics");

test("sortTasks orders overdue then priority then due date", () => {
  const tasks = [
    { title: "c", priority: "low", dueDate: "2026-12-10", status: "todo", createdAt: "2026-12-01T10:00:00Z" },
    { title: "a", priority: "urgent", dueDate: null, status: "todo", createdAt: "2026-12-01T09:00:00Z" },
    { title: "b", priority: "high", dueDate: "2026-11-30", status: "todo", createdAt: "2026-12-01T08:00:00Z" }
  ];
  const sorted = sortTasks(tasks, new Date("2026-12-04T00:00:00Z"));
  assert.equal(sorted[0].title, "b");
  assert.equal(sorted[1].title, "a");
  assert.equal(sorted[2].title, "c");
});

test("extract and apply placeholders", () => {
  const input = "git checkout {{branch}} && npm run {{script}}";
  assert.deepEqual(extractPlaceholders(input), ["branch", "script"]);
  const result = applyPlaceholders(input, { branch: "main", script: "test" });
  assert.equal(result, "git checkout main && npm run test");
});

test("writeDataAtomic writes full JSON payload", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "task-vault-"));
  const target = path.join(tempDir, "data.json");
  const payload = { version: 1, tasks: [{ id: "1", title: "x" }], vault: [] };
  await writeDataAtomic(target, payload);
  const raw = await fs.readFile(target, "utf8");
  const parsed = JSON.parse(raw);
  assert.equal(parsed.tasks[0].title, "x");
});

test("normalizeTask defaults to operativa and normalizes jira key", () => {
  const task = normalizeTask({
    title: "Seguimiento historia",
    priority: "high",
    status: "todo",
    jiraIssueKey: "ab-123"
  });
  assert.equal(task.workType, "operativa");
  assert.equal(task.jiraIssueKey, "AB-123");
});

test("buildSprintMetricsPayload separates team and personal metrics", () => {
  const payload = buildSprintMetricsPayload({
    user: { accountId: "acc-1", displayName: "Justin" },
    sprintEntries: [
      {
        sprint: { id: 10, name: "Sprint 10", state: "active" },
        issues: [
          {
            key: "VD-1",
            status: "Done",
            issueType: "Story",
            priority: "Must",
            storyPoints: 5,
            assignee: "Justin",
            assigneeAccountId: "acc-1"
          },
          {
            key: "VD-2",
            status: "Fixing",
            issueType: "Bug",
            priority: "Highest",
            storyPoints: 3,
            assignee: "Justin",
            assigneeAccountId: "acc-1"
          },
          {
            key: "VD-3",
            status: "Done",
            issueType: "Task",
            priority: "Low",
            storyPoints: 2,
            assignee: "Otro",
            assigneeAccountId: "acc-2"
          }
        ]
      }
    ]
  });

  assert.equal(payload.active.team.totalCount, 3);
  assert.equal(payload.active.team.completedPoints, 7);
  assert.equal(payload.active.me.totalCount, 2);
  assert.equal(payload.active.me.completedPoints, 5);
  assert.equal(payload.active.me.openBugs, 1);
  assert.equal(payload.active.me.pointsCompletionRate, 63);
});

test("analyzeIssueChangelog detects Inspection to In Progress bounce-back and cycle time", () => {
  const boardMap = buildBoardColumnMap(
    [
      { name: "To Do", statuses: [{ id: "1" }] },
      { name: "In Progress", statuses: [{ id: "2" }] },
      { name: "Waiting for dependency", statuses: [{ id: "3" }] },
      { name: "Inspection", statuses: [{ id: "4" }] },
      { name: "Done", statuses: [{ id: "5" }] }
    ],
    [
      { id: "1", name: "Ready for Sprinting" },
      { id: "2", name: "IN PROGRESS" },
      { id: "3", name: "Waiting for Dependency" },
      { id: "4", name: "Testing" },
      { id: "5", name: "Done" }
    ]
  );

  const analyzed = analyzeIssueChangelog(
    {
      key: "VD20-900",
      summary: "Flujo pagos",
      status: "Done",
      statusId: "5",
      issueType: "Story",
      storyPoints: 5,
      assignee: "Justin",
      created: "2026-12-01T00:00:00Z",
      changelogHistories: [
        {
          created: "2026-12-02T00:00:00Z",
          author: { displayName: "Justin" },
          items: [{ field: "status", from: "1", fromString: "Ready for Sprinting", to: "2", toString: "IN PROGRESS" }]
        },
        {
          created: "2026-12-04T00:00:00Z",
          author: { displayName: "Justin" },
          items: [{ field: "status", from: "2", fromString: "IN PROGRESS", to: "4", toString: "Testing" }]
        },
        {
          created: "2026-12-05T00:00:00Z",
          author: { displayName: "QA Reviewer" },
          items: [{ field: "status", from: "4", fromString: "Testing", to: "2", toString: "IN PROGRESS" }]
        },
        {
          created: "2026-12-06T00:00:00Z",
          author: { displayName: "Justin" },
          items: [{ field: "status", from: "2", fromString: "IN PROGRESS", to: "5", toString: "Done" }]
        }
      ]
    },
    { boardColumnMap: boardMap, now: Date.parse("2026-12-08T00:00:00Z") }
  );

  assert.equal(analyzed.returnCount, 1);
  assert.equal(analyzed.returnEvents[0].fromStatus, "Testing");
  assert.equal(analyzed.returnEvents[0].toStatus, "IN PROGRESS");
  assert.equal(analyzed.returnEvents[0].by, "QA Reviewer");
  assert.equal(analyzed.devDays, 3);
  assert.equal(analyzed.qaDays, 1);
  assert.equal(analyzed.cycleTimeDays, 4);
  assert.equal(analyzed.done, true);
});

test("quality metrics count returned Stories only and exclude Bugs", () => {
  const payload = buildSprintMetricsPayload({
    user: { accountId: "acc-1", displayName: "Justin" },
    sprintEntries: [
      {
        sprint: { id: 20, name: "Sprint 20", state: "active" },
        issues: [
          {
            key: "VD-10",
            status: "Done",
            done: true,
            reachedQaOrDone: true,
            issueType: "Story",
            storyPoints: 5,
            assignee: "Justin",
            assigneeAccountId: "acc-1",
            returnCount: 0,
            returnEvents: []
          },
          {
            key: "VD-11",
            status: "IN PROGRESS",
            done: false,
            reachedQaOrDone: true,
            issueType: "Story",
            storyPoints: 3,
            assignee: "Justin",
            assigneeAccountId: "acc-1",
            returnCount: 1,
            returnEvents: [{ fromStatus: "Testing", toStatus: "IN PROGRESS" }]
          },
          {
            key: "VD-12",
            status: "Fixing",
            done: false,
            reachedQaOrDone: true,
            issueType: "Bug",
            storyPoints: 0,
            assignee: "Justin",
            assigneeAccountId: "acc-1",
            returnCount: 2,
            returnEvents: [{ fromStatus: "Testing", toStatus: "Fixing" }]
          }
        ]
      }
    ]
  });

  assert.equal(payload.active.me.returnedIssuesCount, 1);
  assert.equal(payload.active.me.totalReturnEvents, 1);
  assert.equal(payload.active.me.firstTimeRightRate, 50);
});

test("createBackup never overwrites a backup made in the same second", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "tv-backup-"));
  const dataPath = path.join(dir, "data.json");
  const backupsDir = path.join(dir, "backups");
  await fs.mkdir(backupsDir);
  await fs.writeFile(dataPath, "original");
  const first = await createBackup(dataPath, backupsDir, 30);
  await fs.writeFile(dataPath, "segundo");
  const second = await createBackup(dataPath, backupsDir, 30);
  assert.notEqual(first, second);
  assert.equal(await fs.readFile(first, "utf8"), "original");
  assert.equal(await fs.readFile(second, "utf8"), "segundo");
  // Con keep = 1 se conserva el más reciente.
  await fs.writeFile(dataPath, "tercero");
  const third = await createBackup(dataPath, backupsDir, 1);
  assert.deepEqual(await fs.readdir(backupsDir), [path.basename(third)]);
  await fs.rm(dir, { recursive: true, force: true });
});

test("normalizers keep original dates when the record is its own existing copy (import)", () => {
  const stamp = "2026-01-15T10:00:00.000Z";
  const task = { id: "t1", title: "x", status: "done", createdAt: stamp, completedAt: stamp };
  const normalized = normalizeTask(task, task);
  assert.equal(normalized.id, "t1");
  assert.equal(normalized.createdAt, stamp);
  assert.equal(normalized.completedAt, stamp);
  const entry = { id: "v1", title: "y", type: "link", createdAt: stamp };
  assert.equal(normalizeVaultEntry(entry, entry).createdAt, stamp);
});

test("el tipo eliminado 'access' se convierte en enlace al normalizar y al leer", async () => {
  assert.equal(normalizeVaultEntry({ title: "Jira", type: "access" }).type, "link");
  assert.throws(() => normalizeVaultEntry({ title: "x", type: "otro" }), /Invalid vault type/);

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "tv-access-"));
  const file = path.join(dir, "data.json");
  await fs.writeFile(file, JSON.stringify({ tasks: [], vault: [{ id: "a", title: "Jira", type: "access" }] }));
  const data = await readData(file);
  assert.equal(data.vault[0].type, "link");
  await fs.rm(dir, { recursive: true, force: true });
});

test("mapJiraTransitions extracts required fields without defaults and findMatchingTransition matches target", () => {
  const transitions = mapJiraTransitions([
    {
      id: "31",
      name: "Ready for QA",
      to: { id: "1002", name: "Progress Done" },
      fields: {
        resolution: { name: "Resolución", required: true, hasDefaultValue: false },
        assignee: { name: "Responsable", required: true, hasDefaultValue: true },
        comment: { name: "Comentario", required: false }
      }
    },
    {
      id: "41",
      name: "Terminar",
      to: { id: "1003", name: "Done" }
    }
  ]);

  assert.deepEqual(transitions[0], {
    id: "31",
    name: "Ready for QA",
    toStatus: "Progress Done",
    toStatusId: "1002",
    requiredFields: ["Resolución"]
  });
  assert.equal(findMatchingTransition(transitions, "  progress   done ")?.id, "31");
  assert.equal(findMatchingTransition(transitions, "terminar")?.id, "41");
  assert.equal(findMatchingTransition(transitions, "Blocked"), null);
});

test("findCustomFieldIds, isFlaggedFieldValue and textToAdf handle Jira fields and ADF comments", () => {
  const fields = [
    { id: "customfield_10016", name: "Story Points", key: "customfield_10016" },
    {
      id: "customfield_10021",
      name: "Flagged",
      clauseNames: ["Flagged"],
      schema: { custom: "com.atlassian.jira.plugin.system.customfieldtypes:multicheckboxes" }
    }
  ];
  assert.deepEqual(findCustomFieldIds(fields), {
    storyPointsFieldId: "customfield_10016",
    flaggedFieldId: "customfield_10021"
  });
  assert.equal(isFlaggedFieldValue([{ value: "Impediment" }]), true);
  assert.equal(isFlaggedFieldValue([]), false);
  assert.equal(isFlaggedFieldValue(null), false);

  const adf = textToAdf("Primera línea\nSegunda línea\n\nSegundo párrafo");
  assert.deepEqual(adf, {
    type: "doc",
    version: 1,
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Primera línea" },
          { type: "hardBreak" },
          { type: "text", text: "Segunda línea" }
        ]
      },
      {
        type: "paragraph",
        content: [{ type: "text", text: "Segundo párrafo" }]
      }
    ]
  });
});

test("normalizeJiraNotes normalizes issue keys, drops blanks and preserves timestamps", () => {
  assert.equal(normalizeJiraIssueKey(" vd-42 "), "VD-42");
  assert.equal(normalizeJiraIssueKey("invalid"), null);

  const notes = normalizeJiraNotes({
    " vd-10 ": { content: "Esperando endpoint de Carlos", updatedAt: "2026-12-10T12:00:00.000Z" },
    "VD-11": { content: "   " },
    badkey: { content: "se descarta" }
  });
  assert.deepEqual(notes, {
    "VD-10": { content: "Esperando endpoint de Carlos", updatedAt: "2026-12-10T12:00:00.000Z" }
  });
});
