import { expect, test } from "bun:test";
import { join } from "node:path";
import { listCommand } from "../commands/list";
import { observeProject } from "../commands/observe";
import type { TickIntent } from "../plan/ops/tick";
import { listOutbox, outboxDir, queueIntent } from "../record/outbox";
import { localProgressOr } from "../runtime/claude/local-progress";
import { parseOrdinary } from "../runtime/codex/invocation";
import { localReport } from "../runtime/codex/ordinary-context";
import { fakeRecord, fakeRecordReadPort, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { claimant } from "./runtime-claim-factories";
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
    const queue = outboxDir(common);
    const now = new Date(120_000);
    const tick: TickIntent = { spec: "alpha", phase: "1", task: "1.1", evidence: "queued", at: now.toISOString(), tree: "here", session: "q" };
    queueIntent(queue, { session: "q", command: "tick", args: tick }, now);
    const before = listOutbox(queue);
    const record = fakeRecord();
    record.tracking = seedRecord(record, joinedDocs("alpha", phases, { planVersion: 3 }));
    record.fetchedAt = new Date(0);
    const deps = {
      runner: stubRunner([[["git", "rev-parse"], { stdout: common }]]), asyncRunner: asyncStubRunner([]), now, readers: [],
      seams: { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record) }) },
    };
    const status = () => observeProject(tree.root, { kind: "status", name: "alpha", local: true }, deps);
    const hit = await status();
    if (!hit.ok) throw Error(hit.reason);
    expect(hit.value).toContain("1 of 2 done");
    expect(hit.value).toContain("1 change not shared yet");
    expect(hit.value).toContain("Tree is ahead");
    expect(hit.value).not.toContain("Run join");
    expect(listOutbox(queue)).toEqual(before);
    expect(hit.value).toMatch(/local copy from .* ago · plan v3/);
    expect(await observeProject(tree.root, { kind: "table", args: ["alpha"], local: true }, deps))
      .toMatchObject({ ok: false, reason: expect.stringContaining("unavailable for other") });
    tree.write("nested/docs/specs/alpha/CLAUDE.md", "# Duplicate");
    expect(await status()).toMatchObject({ ok: false, reason: expect.stringContaining("2 specs are named alpha") });
    expect(record.fetches).toBe(0);
  } finally { tree.cleanup(); }
});

test("implicit status cannot disguise an unreadable newer default as checkout progress", async () => {
  const tree = createTree();
  try {
    tree.spec("alpha", { "progress.md": "- [ ] Phase 1 — Older → `phases/phase-1.md`\n" });
    const runner = stubRunner([
      [["git", "symbolic-ref", "--short", "HEAD"], { stdout: "main" }],
      [["git", "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { stdout: "origin/main" }],
      [["git", "rev-parse", "--verify"], { stdout: "a".repeat(40) }],
      [["git", "merge-base"], {}], [["git", "diff"], { code: 1 }],
    ]);
    const report = (args: string) => localReport(parseOrdinary(["spec-status", args], tree.root), tree.root, runner, claimant);
    expect(await report("alpha")).toMatchObject({ ok: false, reason: expect.stringContaining("Cached default unavailable") });
    expect(await report("alpha --local")).toMatchObject({ ok: true, value: expect.stringContaining("Older") });
  } finally { tree.cleanup(); }
});

test("only status and list with --local are read from this checkout, anything else is an ordinary command", async () => {
  const tree = createTree();
  try {
    tree.write(".git/HEAD", "ref: refs/heads/main\n");
    joinedFiles(tree, []);
    const read = { runner: stubRunner([]), asyncRunner: asyncStubRunner([]), env: {} };
    const asked = (...args: string[]) => localProgressOr(tree.root, args, async () => "ordinary", read);
    for (const args of [["context", "status checkout"], ["context", "resume checkout 2"], ["context", "status checkout --published"], ["list", "table", "--local"], ["board"]])
      expect(await asked(...args)).toBe("ordinary");
    await expect(asked("context", "status alpha 2 --local\n")).rejects.toThrow("snapshot unavailable for alpha");
  } finally { tree.cleanup(); }
});
