import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { sessionCommand } from "../commands/session";
import { gitAt } from "../core/git";
import { intentRunners, INTENT_PLANNERS } from "../plan/intents";
import { validateRecordDoc } from "../plan/kinds";
import { tickPlan } from "../plan/ops/tick";
import { planMemoryFor } from "../plan/plan-version";
import { recordWorld, sendRecordIntent } from "../plan/record-send";
import { readJoinedPlan } from "../plan/state-source";
import { dropEntry, flushOutbox, listOutbox, queueIntent, type IntentRunners } from "../record/outbox";
import { visibleDocuments } from "../record/visible-documents";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { fakeCheckout, phaseDeps } from "./command-deps";
import { docOf, fakeRecord, seedRecord, viewOf } from "./fake-record";
import { ALPHA_PHASES, joinedDocs, phaseDoc, sessionDoc, task } from "./record-factories";
import { strictRunner } from "./stub-runner";

const now = new Date("2026-12-11T12:00:00Z");
const ref = legacyClaudeRef("s1");
const host = hostname();
const actor = { ref, host };
const docs = joinedDocs("alpha", ALPHA_PHASES);
const tick = { spec: "alpha", phase: "2", task: "2.3", at: now.toISOString(), tree: "a", session: ref.id, evidence: "a".repeat(40) + " on origin/feat/a" };
const options = { validate: validateRecordDoc, pause: async () => {} };
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "spec-replay-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("session end cannot delete a remote namesake at the same qualified path", async () => {
  const checkout = fakeCheckout({ commonDir: dir });
  const tip = seedRecord(checkout.record, { [sessionDocPath(ref)]: sessionDoc({ ref, host: "elsewhere", who: "spec-tests" }) });
  const deps = phaseDeps({ ...checkout, now: () => now, env: { CLAUDE_CODE_SESSION_ID: ref.id } });
  expect(await sessionCommand(dir, ["end"], deps)).toContain("not ended");
  expect(checkout.record.tip).toBe(tip);
});

test("session end rechecks a replacement even within the same timestamp", async () => {
  const checkout = fakeCheckout({ commonDir: dir });
  const path = sessionDocPath(ref);
  const original = sessionDoc({ ref, host, who: "spec-tests", lastWriteAt: "2026-12-11T12:00:00Z" });
  seedRecord(checkout.record, { [path]: original });
  const next = { ...original, title: "resumed" };
  checkout.record.racerBeforeNextPush = () => { seedRecord(checkout.record, { [path]: next }); };
  const deps = phaseDeps({ ...checkout, now: () => now, env: { CLAUDE_CODE_SESSION_ID: ref.id } });
  expect(await sessionCommand(dir, ["end"], deps)).toContain("not ended");
  expect(docOf(checkout.record, path)).toEqual(next);
});

test("conflicting environment evidence cannot adopt a plan, enqueue or drain another session's work", async () => {
  const checkout = fakeCheckout({ commonDir: dir });
  const env = { CLAUDE_CODE_SESSION_ID: ref.id, CODEX_THREAD_ID: ref.id };
  const deps = phaseDeps({ ...checkout, now: () => now, env });
  const world = recordWorld(dir, deps);
  if (!world.outbox) throw Error("no fixture outbox");
  queueIntent(world.outbox, { session: ref.id, command: "tick", args: tick }, now);
  expect(planMemoryFor(env, dir)).toBeUndefined();
  expect(await sendRecordIntent(world, "tick", tick, tickPlan(tick))).toMatchObject({ kind: "refused" });
  expect(checkout.record.fetches).toBe(0);
  expect(listOutbox(world.outbox)).toHaveLength(1);
});

test("a qualified completion is idempotent only on the original source and machine", () => {
  const completed = task({ id: tick.task, done: true, doneBy: ref.id, doneBySession: actor });
  const view = viewOf(joinedDocs("alpha", [phaseDoc({ id: "2", tasks: [completed] })]));
  expect(tickPlan({ ...tick, actor })(view)).toEqual({ unchanged: true });
  expect(tickPlan({ ...tick, actor: { ...actor, host: "elsewhere" } })(view)).toHaveProperty("refused");
  for (const runtime of ["claude", "codex"] as const) {
    const different = { host, ref: { ...ref, source: { runtime, key: "elsewhere" } } };
    expect(tickPlan({ ...tick, actor: different })(view)).toHaveProperty("refused");
  }
});

test("a valid local replay preserves task extensions and never synthesizes a fresh heartbeat", async () => {
  const record = fakeRecord();
  const tasks = [{ ...task({ id: tick.task }), extra: { keep: 1 } }, { ...task({ id: "2.4" }), extra: 2 }];
  seedRecord(record, joinedDocs("alpha", [phaseDoc({ id: "2", tasks })]));
  queueIntent(dir, { command: "tick", session: ref.id, actor, args: { ...tick, actor } }, now);
  const runners = intentRunners(gitAt(dir, strictRunner([])));
  expect(await flushOutbox(record, dir, runners, options)).toMatchObject({ sent: 1, pending: 0 });
  expect(docOf(record, "specs/alpha/phases/2.json")).toMatchObject({ tasks: [{ done: true, doneBySession: actor, extra: { keep: 1 } }, { extra: 2 }] });
  expect(docOf(record, sessionDocPath(ref))).toBeUndefined();
});

test("inconsistent session evidence blocks both the overlay and the push before replay", async () => {
  const record = fakeRecord();
  const tip = seedRecord(record, docs);
  queueIntent(dir, { session: "other", command: "tick", args: { ...tick, unpushed: true } }, now);
  queueIntent(dir, { session: ref.id, actor, command: "tick", args: { ...tick, actor: { ...actor, host: "other" }, unpushed: true } }, now);
  queueIntent(dir, { session: ref.id, actor, command: "ask", args: { spec: "alpha", phase: "2", by: "other", question: "Ship?", at: tick.at } }, now);
  const overlay = visibleDocuments(viewOf(docs), listOutbox(dir), INTENT_PLANNERS, { validate: validateRecordDoc });
  expect(readJoinedPlan(overlay, "alpha")?.phases[0]?.tasks[0]?.done).toBe(false);
  const runners = intentRunners(gitAt(dir, strictRunner([])));
  expect(await flushOutbox(record, dir, runners, options)).toMatchObject({ pending: 3, sent: 0 });
  expect(record.tip).toBe(tip);
});

test("the legacy writer leaves other runtimes, sources and machines pending, even with equal native IDs", async () => {
  const record = fakeRecord();
  const tip = seedRecord(record, docs);
  const other = [
    { ...actor, host: "elsewhere" },
    { host, ref: { ...ref, source: { runtime: "codex", key: ref.source.key } } },
    { host, ref: { ...ref, source: { runtime: "claude", key: "elsewhere" } } },
    { host, ref: null },
  ];
  for (const [i, actor] of other.entries()) {
    const entry = { n: i + 1, queuedAt: now.toISOString(), session: ref.id, actor, command: "tick", args: { ...tick, actor } };
    writeFileSync(join(dir, `${entry.n}.json`), JSON.stringify(entry));
  }
  const before = listOutbox(dir);
  const runners = intentRunners(gitAt(dir, strictRunner([])));
  expect(await flushOutbox(record, dir, runners, options)).toMatchObject({ pending: other.length, sent: 0 });
  expect(record.tip).toBe(tip);
  expect(listOutbox(dir)).toEqual(before);
});

test("a payload with the wrong file number cannot redirect removal to somebody else's entry", async () => {
  const record = fakeRecord();
  seedRecord(record, docs);
  const entry = { n: 2, queuedAt: now.toISOString(), command: "tick", session: ref.id, args: tick };
  writeFileSync(join(dir, "1.json"), JSON.stringify(entry));
  queueIntent(dir, { session: "other", command: "future", args: {} }, now);
  const original = readFileSync(join(dir, "2.json"), "utf8");
  await flushOutbox(record, dir, intentRunners(gitAt(dir, strictRunner([]))), options);
  expect(readFileSync(join(dir, "2.json"), "utf8")).toBe(original);
});

for (const outcome of ["refused", "unchanged"]) {
  test(`${outcome} replay cannot replace or delete a new entry using the same file number`, async () => {
    queueIntent(dir, { session: "s1", command: "fixture", args: {} }, now);
    const runners: IntentRunners = {
      fixture: () => () => {
        expect(dropEntry(dir, 1)).toBe(true);
        expect(queueIntent(dir, { session: "other", command: "future", args: {} }, now)).toBe(1);
        return outcome === "refused" ? { refused: "conflict" } : { unchanged: true };
      },
    };
    await flushOutbox(fakeRecord(), dir, runners, options);
    expect(listOutbox(dir)).toMatchObject([{ n: 1, session: "other", command: "future" }]);
  });
}
