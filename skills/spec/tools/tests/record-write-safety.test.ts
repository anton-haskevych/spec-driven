import { afterEach, beforeEach, expect, test } from "bun:test";
import { hostname } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { joinCommand } from "../commands/join";
import { sessionCommand } from "../commands/session";
import { recordCommand } from "../commands/record";
import { phaseCommand } from "../commands/phase";
import { writeJoinedField } from "../commands/spec-field-write";
import { gitAt } from "../core/git";
import { phaseDocPath, prDocPath, questionDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { planMemoryFor } from "../plan/plan-version";
import { prSyncPlan } from "../plan/pr-sync";
import { writeRecord } from "../record/write";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { stampedBy } from "../sessions/facts";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { fakeCheckout, joinDeps, phaseDeps, recordDeps } from "./command-deps";
import { fakeChanges, docOf, seedRecord, viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, prDoc, questionDoc, releaseRequest, sealedRelease, sessionDoc, specDoc } from "./record-factories";
import { createTree, joinedFiles, withSettings, type Tree } from "./tree";

const spec = "alpha";
const specPath = specDocPath(spec);
const path = phaseDocPath(spec, "1");
const prPath = prDocPath(spec, "A");
const now = new Date("2026-12-11T16:00:00Z");
const env = { CLAUDE_CODE_SESSION_ID: "s1" };
const conflicting = { ...env, CODEX_THREAD_ID: "s1" };
const options = { validate: validateRecordDoc, pause: async () => {} };
const docs = joinedDocs(spec, [phaseDoc()], { layout: RECORD_LAYOUT });
let tree: Tree;

beforeEach(() => {
  tree = createTree("spec-record-writes-");
  withSettings(tree);
  joinedFiles(tree, [phaseDoc()]);
  tree.write("docs/specs/alpha/progress.md", "# Alpha\n\n- [ ] Phase 1 — Phase 1 → `phases/phase-1.md`\n");
});
afterEach(() => tree.cleanup());

function fixture(data: Record<string, unknown> = docs) {
  const checkout = fakeCheckout({ commonDir: tree.root });
  const tip = seedRecord(checkout.record, data);
  return { ...checkout, env, now: () => now, tip };
}

test("a conflicting runtime cannot become an anonymous writer of direct plans or unjoin", async () => {
  const deps = fixture();
  const stamp = stampedBy(gitAt(tree.root, deps.runner), conflicting, tree.root, now);
  expect(stamp(() => ({ ops: [{ op: "delete", path }] }))(viewOf(docs))).toHaveProperty("refused");
  expect(await recordCommand(tree.root, ["export", spec, "--unjoin"], recordDeps({ ...deps, env: conflicting }))).toContain("cannot verify");
  expect(deps.record.tip).toBe(deps.tip);
});

test("a newer phase note cannot be cleared or replaced by an older queued edit", async () => {
  const handoff = { at: "2026-12-11T18:00:00Z", by: "another", note: "Keep me" };
  const deps = fixture({ ...docs, [path]: phaseDoc({ handoff }) });
  const line = await phaseCommand(tree.root, ["note", spec, "1", "--clear"], phaseDeps(deps));
  expect(line).toContain("newer");
  expect(deps.record.tip).toBe(deps.tip);
});

test("join from a tree binds imported ticks to the verified writer", async () => {
  const deps = fixture();
  tree.write("docs/specs/alpha/phases/phase-1.md", "## Deliverables\n\n- [x] Do the thing\n");
  const args = [spec, "--from-tree"];
  expect(await joinCommand(tree.root, args, joinDeps({ ...deps, env: conflicting }))).toContain("cannot verify");
  expect(deps.record.tip).toBe(deps.tip);
  expect(await joinCommand(tree.root, args, joinDeps(deps))).toContain("recorded 1 tick");
  const ref = legacyClaudeRef("s1");
  expect(docOf(deps.record, path)).toMatchObject({ tasks: [{ done: true, doneBy: ref.id, doneBySession: { ref, host: hostname() } }] });
  expect(docOf(deps.record, sessionDocPath(ref))).toMatchObject({ spec, ref });
});

test("a future session schema cannot be ended as a known session", async () => {
  const ref = legacyClaudeRef("s1");
  const deps = fixture({ [sessionDocPath(ref)]: { ...sessionDoc({ ref, host: hostname(), who: "spec-tests" }), schemaVersion: 99 } });
  expect(await sessionCommand(tree.root, ["end"], phaseDeps(deps))).toContain("not ended");
  expect(deps.record.tip).toBe(deps.tip);
});

test("IDs which differ only in punctuation have separate notices and hook throttling", () => {
  const own = planMemoryFor(env, tree.root);
  own?.show(spec, { version: 2, phases: [] });
  own?.triedFetch(now, true);
  const other = planMemoryFor({ CLAUDE_CODE_SESSION_ID: "s.1" }, tree.root);
  expect(other?.specs()).toEqual([]);
  expect(other?.lastFetch()).toBeUndefined();
});

test("a joined phase edit stamps the version it lands and keeps raw extensions", async () => {
  const deps = fixture({ ...docs, [path]: { ...phaseDoc(), extension: [1] } });
  const line = await phaseCommand(tree.root, ["set", spec, "1", "--title", "Edited"], phaseDeps(deps));
  expect(line).toContain("plan v2");
  expect(docOf(deps.record, path)).toMatchObject({ title: "Edited", extension: [1] });
  expect(docOf(deps.record, sessionDocPath(legacyClaudeRef("s1")))).toMatchObject({ spec, planVersion: 2 });
});

for (const [key, value, other] of [["owner", "Alex", "Tony"], ["ship", "auto", "hold-for-review"], ["focus", "must", "could"]] as const) {
  test(`a racing ${key} edit stays authoritative`, async () => {
    const deps = fixture();
    deps.record.racerBeforeNextPush = () => { seedRecord(deps.record, { [specPath]: specDoc({ name: spec, layout: RECORD_LAYOUT, [key]: other }) }); };
    const result = await writeJoinedField(tree.root, { spec, key, value, ...(key === "focus" ? { focus: "add" } : {}) }, deps);
    // It was saved in time and didn't fit any more when it was sent.
    expect(result?.kind).toBe("saved");
    expect(docOf(deps.record, specPath)).toMatchObject({ [key]: other });
    expect(fakeChanges(deps.record).notKept("s1", false)).toEqual([expect.stringContaining("was not kept")]);
  });
}

test("malformed layout metadata and incomplete joined plans cannot authorize file or shared edits", async () => {
  for (const invalid of [{ [META_PATH]: { layout: "future" } }, { [path]: null }, { [specPath]: null }, { [specPath]: specDoc({ name: spec, layout: 99 }) }]) {
    const deps = fixture({ ...docs, ...invalid });
    const line = await phaseCommand(tree.root, ["set", spec, "1", "--title", "Edited"], phaseDeps(deps));
    expect(line).not.toContain("plan v2");
    expect(await writeJoinedField(tree.root, { spec, key: "owner", value: "Taras" }, deps)).toHaveProperty("kind", "refused");
    expect(deps.record.tip).toBe(deps.tip);
    expect(readFileSync(join(tree.root, "docs/specs/alpha/phases/phase-1.md"), "utf8")).toStartWith("# Phase 1\n");
  }
});

test.each([
  ["unrecognized documents", { "specs/alpha/future.json": { keep: true } }],
  ["a release somebody waits for", { [specPath]: specDoc({ name: spec, layout: 6, release: releaseRequest({ pr: 42, sealed: sealedRelease() }) }) }],
])("unjoin never deletes %s or writes a competing plan", async (_, extra) => {
  const deps = fixture({ ...docs, ...extra });
  const line = await recordCommand(tree.root, ["export", spec, "--unjoin"], recordDeps(deps));
  expect(line).toContain("refused");
  expect(deps.record.tip).toBe(deps.tip);
});

test("unjoin cannot delete a plan that changed after export", async () => {
  const deps = fixture();
  deps.record.racerBeforeNextPush = () => { seedRecord(deps.record, { [path]: phaseDoc({ title: "New title" }) }); };
  const line = await recordCommand(tree.root, ["export", spec, "--unjoin"], recordDeps(deps));
  expect(line).toContain("still on the board");
  expect(docOf(deps.record, path)).toMatchObject({ title: "New title" });
  expect(readFileSync(join(tree.root, "docs/specs/alpha/progress.md"), "utf8")).toContain("> On the board since");
});

test("a phase answer cannot follow a new question that replaces the one shown", async () => {
  const question = questionDoc({ about: "alpha#1" });
  const q1 = questionDocPath(spec, "q1");
  const q2 = questionDocPath(spec, "q2");
  const deps = fixture({ ...docs, [q1]: question });
  deps.record.racerBeforeNextPush = () => { seedRecord(deps.record, {
    [q1]: { ...question, answer: { text: "no", by: "A", at: now.toISOString() } },
    [q2]: { ...question, id: "q2", question: "Different decision?" },
  }); };
  const line = await phaseCommand(tree.root, ["unpark", spec, "1", "yes"], phaseDeps(deps));
  expect(line).toContain("not sent yet");
  expect(fakeChanges(deps.record).notKept("s1", false)).toHaveLength(1);
  expect(docOf(deps.record, q2)).not.toHaveProperty("answer");
});

test("a frozen plan is never edited as a file when origin and its cache are unavailable", async () => {
  const deps = fixture();
  joinedFiles(tree, [phaseDoc()]);
  deps.record.offline = true;
  const result = await writeJoinedField(tree.root, { spec, key: "owner", value: "Alex" }, deps);
  expect(result?.kind).toBe("refused");
  expect(deps.record.tip).toBe(deps.tip);
});

const seen = { number: 44, state: "open" as const, branch: prDoc().branch, headRefOid: "first" };

test("PR sync keeps extensions and clears obsolete merge details for a new number", async () => {
  const deps = fixture({ ...docs, [prPath]: { ...prDoc({ number: 43, state: "merged", mergedSha: "old" }), custom: { keep: 1 } } });
  const plan = prSyncPlan([{ spec, seen }], () => false);
  expect((await writeRecord(deps.record, plan, options)).kind).toBe("landed");
  expect(docOf(deps.record, prPath)).toEqual({ ...prDoc(seen), custom: { keep: 1 } });
});

test("a stale GitHub observation cannot roll back a new head or a merge", async () => {
  const deps = fixture({ ...docs, [prPath]: prDoc() });
  const plan = prSyncPlan([{ spec, seen }], () => false);
  const changed = prDoc({ ...seen, headRefOid: "newer", state: "merged", mergedSha: "shipped" });
  deps.record.racerBeforeNextPush = () => { seedRecord(deps.record, { [prPath]: changed }); };
  await writeRecord(deps.record, plan, options);
  expect(docOf(deps.record, prPath)).toEqual(changed);
});
