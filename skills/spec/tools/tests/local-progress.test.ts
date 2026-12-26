import { expect, test } from "bun:test";
import { join } from "node:path";
import { listCommand } from "../commands/list";
import { tickPlan, type TickIntent } from "../plan/ops/tick";
import { planning } from "../plan/intents";
import { localProgressOr } from "../commands/local-progress";
import { fakeRecord, fakeChanges, fakeRecordReadPort, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { asyncStubRunner, stubRunner } from "./stub-runner";
import { createTree, joinedFiles, withSettings } from "./tree";

test("local table refuses frozen progress without fetching even with an origin", async () => {
  const tree = createTree();
  try {
    withSettings(tree);
    joinedFiles(tree, []);
    const runner = stubRunner([[["git", "remote", "get-url", "origin"], { stdout: "origin" }],
      [["git", "symbolic-ref"], { code: 1 }], [["git", "for-each-ref"], {}]]);
    const deps = { runner, asyncRunner: asyncStubRunner([]), env: {}, now: new Date(), claudeHome: tree.root };
    const result = await listCommand(tree.root, ["table", "--json", "--local"], deps);
    expect(runner.calls.filter(call => call.includes("fetch") || call.includes("ls-remote"))).toEqual([]);
    expect(JSON.parse(result)).toMatchObject({ error: expect.stringContaining("snapshot unavailable for alpha") });
    tree.write("docs/specs/_backlog/renewals.md", "---\ntitle: Renew memberships\n---\n");
    const local = { ...deps, now: () => deps.now };
    const files = await localProgressOr(tree.root, ["context", "list table --local"], async () => "ordinary", local);
    expect(files).toContain("| renewals |");
    expect(files).toContain("coverage unknown");
    expect(files).toContain("snapshot unavailable for alpha");
    expect(files).not.toContain("| alpha |");
    expect(JSON.parse(await listCommand(tree.root, ["table", "--json", "--local"], deps))).toEqual(JSON.parse(result));
    // Without --local the dispatcher asks the remote first. The table itself never does.
    await listCommand(tree.root, ["table"], deps);
    expect(runner.calls.filter(call => call.includes("fetch") || call.includes("ls-remote"))).toEqual([]);
  } finally { tree.cleanup(); }
});

test("bare local list with no cached default uses only checkout data", async () => {
  const tree = createTree();
  try {
    tree.spec("file-plan", {});
    const runner = stubRunner([]);
    const asyncRunner = asyncStubRunner([]);
    const text = await listCommand(tree.root, ["--local"], { runner, asyncRunner, env: {}, now: new Date(), claudeHome: tree.root });
    expect(runner.calls.every(([tool]) => tool === "git")).toBeTrue();
    expect(asyncRunner.calls).toBeEmpty();
    expect(text).toContain("file-plan");
    expect(text).toContain("cached origin/HEAD");
  } finally { tree.cleanup(); }
});

test("local status isolates one joined plan while project views require complete evidence", async () => {
  const tree = createTree();
  try {
    withSettings(tree);
    const phases = [phaseDoc(), phaseDoc({ id: "2", tasks: [task({ id: "2.1", text: "Unsynced" })] })];
    joinedFiles(tree, phases);
    tree.write("docs/specs/alpha/phases/phase-2.md", "## Deliverables\n- [x] Unsynced\n");
    joinedFiles(tree, [], "other");
    const common = join(tree.root, ".git");
    const now = new Date(120_000);
    const tick: TickIntent = { spec: "alpha", phase: "1", task: "1.1", evidence: "c".repeat(40) + " on origin/feat/test", at: now.toISOString(), tree: "here", session: "q" };
    const record = fakeRecord();
    record.tracking = seedRecord(record, joinedDocs("alpha", phases, { planVersion: 3 }));
    record.fetchedAt = new Date(0);
    const changes = fakeChanges(record);
    expect(changes.save({ command: "tick", args: tick }, tickPlan(tick), planning).kind).toBe("saved");
    const deps = {
      runner: stubRunner([[["git", "rev-parse"], { stdout: common }]]), asyncRunner: asyncStubRunner([]), env: {}, now: () => now,
      seams: { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record), changes }) },
    };
    const read = (request: string) => localProgressOr(tree.root, ["context", request], async () => "ordinary", deps);
    const status = () => read("status alpha --local");
    const hit = await status();
    expect(hit).toContain("alpha · left: code 1 · awaiting merge 1");
    expect(hit).toContain("1 change not sent yet");
    expect(hit).toContain("Tree is ahead");
    expect(hit).not.toContain("Run join");
    expect(hit).toMatch(/local copy from .* ago · plan v3/);
    await expect(read("list table alpha --local")).rejects.toThrow("unavailable for other");
    tree.write("nested/docs/specs/alpha/CLAUDE.md", "# Duplicate");
    await expect(status()).rejects.toThrow("2 specs are named alpha");
    expect(record.fetches).toBe(0);
  } finally { tree.cleanup(); }
});

test("only status and list with --local are read from this checkout, anything else is an ordinary command", async () => {
  const tree = createTree();
  try {
    tree.write(".git/HEAD", "ref: refs/heads/main\n");
    joinedFiles(tree, []);
    const read = { runner: stubRunner([]), asyncRunner: asyncStubRunner([]), env: {}, now: () => new Date() };
    const asked = (...args: string[]) => localProgressOr(tree.root, args, async () => "ordinary", read);
    for (const args of [["context", "status checkout"], ["context", "resume checkout 2"], ["context", "status checkout --published"], ["list", "table", "--local"], ["board"]])
      expect(await asked(...args)).toBe("ordinary");
    await expect(asked("context", "status alpha 2 --local\n")).rejects.toThrow("snapshot unavailable for alpha");
  } finally { tree.cleanup(); }
});
