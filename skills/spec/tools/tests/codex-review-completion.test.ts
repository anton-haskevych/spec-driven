import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { runCodexEntry, type CodexEntryDeps } from "../runtime/codex/entry";
import { pendingPickup, pickupFile, recordPickup, retired } from "../runtime/codex/pickup-state";
import { fixtureObserver, nativeThread, pilotRunner } from "./codex-fixture";
import { assessment, message, panelFixture } from "./codex-reviewer-receipts-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let original: Tree;
beforeEach(() => { tree = createTree(); original = createTree(); });
afterEach(() => { tree.cleanup(); original.cleanup(); });

const reviewedAt = "b".repeat(40);
async function fixture(full = true) {
  const evidence = await panelFixture(tree, full, realpathSync(original.root));
  const { panel, reads, record } = evidence;
  const { pickup, owner } = panel;
  const { cwd, root, revision, spec, head } = pickup;
  mkdirSync(join(cwd, ".git"));
  tree.spec(spec, {
    "ledger/INDEX.md": "# Ledger Index (layout v1)\n",
    "progress.md": "- [ ] Phase 1 — Total → `phases/phase-1-total.md`\n",
    "phases/phase-1-total.md": "---\nneeds: []\n---\n## Deliverables\n- [ ] Compute total\n",
  });
  const git = pilotRunner(cwd, pickup.original, reviewedAt);
  const file = pickupFile(cwd, git);
  recordPickup(file, pickup);
  const change = `:000000 100644 ${"0".repeat(40)} ${"c".repeat(40)} A\0docs/specs/${spec}/${record.path}\0`;
  const threads: Record<string, ReturnType<typeof nativeThread>> = Object.fromEntries(evidence.threads);
  const deps: CodexEntryDeps = {
    env: { CODEX_THREAD_ID: owner.id }, assets: { root, revision, version: "fixture" },
    now: () => "2026-12-11T22:00:00Z", observe: fixtureObserver(threads, []),
    checkPlanning: () => undefined, reviewEvidence: panel,
    runner: { run(argv, options) {
      const ok = (stdout: string) => ({ code: 0, stderr: "", stdout });
      if (argv[2] === "ls-files") return ok("H docs/specs/checkout/progress.md\0");
      if (argv[1] === "rev-list") return ok(reviewedAt + " " + head);
      if (argv[1] === "diff") return ok(change);
      if (argv[1] === "cat-file") return ok(record.text);
      return git.run(argv, options);
    } },
    connectReview: async () => ({ ok: true, value: { close() {}, async request(method, params) {
      if (method !== "thread/read" && method !== "thread/turns/list" && method !== "thread/items/list") throw Error(method);
      return reads.request(method, params);
    } } }),
  };
  const finish = () => runCodexEntry({
    cwd, revision, legacyProjectDir: pickup.original, skill: join(root, "skills/spec/SKILL.md"),
    request: { mode: "review", name: spec }, reviewedAt,
  }, deps);
  return { ...evidence, deps, finish, file, threads, pickup };
}

test("five authenticated reports preserve dissent and confer no approval", async () => {
  const f = await fixture();
  f.record.text = f.record.text.replace("- none", "- answered | Implement? | Yes.");
  const result = await f.finish();
  if (!result.ok) throw Error(result.reason);
  expect(result.value).toContain("All five specialists reported.");
  expect(result.value).toContain("integration-architect — rethink");
  expect(result.value).toContain("does not establish user approval");
  expect(result.value).not.toContain("Yes.");
  expect(pendingPickup(f.file)).toBeUndefined();
  expect(retired(f.file, f.panel.author)).toBe(true);
});

test("no verdicts preserves all five distinct gaps and the reservation", async () => {
  const f = await fixture(false);
  f.rows.get("a")!.pop();
  f.record.text = f.record.text.replace("[principal-engineer]", "[]").replace("| sound |", "| idle |");
  const result = await f.finish();
  if (result.ok) throw Error("retired an incomplete review");
  expect(result.reason).toContain("coverage has gaps");
  for (const gap of ["idle", "failed", "empty", "timeout", "missing"]) expect(result.reason).toContain(`gap (${gap})`);
  expect(pendingPickup(f.file)).toEqual(f.pickup);
  expect(retired(f.file, f.panel.author)).toBeFalse();
});

test.each(["mismatch", "missing", "authority", "panel"])("refuses %s before retiring the author", async (change) => {
  const f = await fixture();
  if (change === "mismatch") f.rows.get("b")![1]!.item = message(assessment("sound"));
  if (change === "missing") f.rows.delete("b");
  if (change === "authority") f.deps.checkPlanning = () => "board activated";
  if (change === "panel") f.panel.pickup.idleChildren = [];
  expect((await f.finish()).ok).toBe(false);
  expect(f.calls.includes("thread/read a")).toBe(change === "mismatch" || change === "missing");
  expect(pendingPickup(f.file)?.idleChildren).toEqual(["author-child"]);
  expect(retired(f.file, f.panel.author)).toBe(false);
});

test.each(["authority", "competitor", "receipt", "package"])("changed %s during serialized reads preserves the reservation", async (change) => {
  const f = await fixture();
  const read = f.reads.request;
  let locked = false;
  f.reads.request = (method, params) => {
    if (method === "thread/items/list" && params.threadId === "e") {
      locked = existsSync(f.file + ".writer");
      if (change === "authority") f.deps.checkPlanning = () => "board activated";
      if (change === "competitor") f.threads.other = nativeThread("other", f.pickup.cwd);
      if (change === "receipt") recordPickup(f.file, { ...f.pickup, idleChildren: ["replacement"] });
      if (change === "package") f.deps.assets.revision = "changed";
    }
    return read(method, params);
  };
  expect((await f.finish()).ok).toBe(false);
  expect(locked).toBe(true);
  expect(existsSync(f.file + ".writer")).toBe(false);
  expect(pendingPickup(f.file)?.idleChildren).toEqual([change === "receipt" ? "replacement" : "author-child"]);
  expect(retired(f.file, f.panel.author)).toBe(false);
});
