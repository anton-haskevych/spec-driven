import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { sessionCommand } from "../commands/session";
import { tickPlan } from "../plan/ops/tick";
import { recordWorld, saveChangeOf, saveRecordChange } from "../plan/record-send";
import { legacyClaudeRef } from "../sessions/own";
import type { SenderStart } from "../record/sending-turn";
import { endPlan } from "../sessions/stamp";
import { sessionDocPath } from "../sessions/session-doc";
import { fakeCheckout, phaseDeps } from "./command-deps";
import { docOf, seedRecord, viewOf } from "./fake-record";
import { ALPHA_PHASES, joinedDocs, phaseDoc, sessionDoc, task } from "./record-factories";

const now = new Date("2026-12-11T12:00:00Z");
const ref = legacyClaudeRef("s1");
const host = hostname();
const actor = { ref, host };
const docs = joinedDocs("alpha", ALPHA_PHASES);
const tick = { spec: "alpha", phase: "2", task: "2.3", at: now.toISOString(), tree: "a", session: ref.id, evidence: "a".repeat(40) + " on origin/feat/a" };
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

test("a session that can't be verified changes nothing", async () => {
  const checkout = fakeCheckout({ commonDir: dir });
  const tip = seedRecord(checkout.record, docs);
  const env = { CLAUDE_CODE_SESSION_ID: ref.id, CODEX_THREAD_ID: ref.id };
  const world = recordWorld(dir, phaseDeps({ ...checkout, now: () => now, env }));
  expect(await saveRecordChange(world, "tick", tick, tickPlan(tick))).toMatchObject({ kind: "refused" });
  expect(checkout.record.tip).toBe(tip);
  expect(world.changes?.waiting()).toEqual({ ok: true, value: [] });
});

test("while its last change is still here, a session is noted and ends after it, so nobody brings it back", async () => {
  const checkout = fakeCheckout({ commonDir: dir }), started: SenderStart[] = [];
  seedRecord(checkout.record, docs);
  const deps = phaseDeps({ ...checkout, seams: { ...checkout.seams, startSender: (start) => void started.push(start) }, now: () => now, env: { CLAUDE_CODE_SESSION_ID: ref.id } });
  const world = recordWorld(dir, deps), path = sessionDocPath(ref), doc = sessionDoc({ ref, host, who: "spec-tests", lastWriteAt: "2026-12-11T12:00:00Z" });
  seedRecord(checkout.record, { [path]: doc });
  expect(saveChangeOf(world, "tick", { ...tick, actor }, tickPlan({ ...tick, actor }))?.kind).toBe("saved");
  expect(await sessionCommand(dir, ["end"], deps)).toBe("session: s1 ends by itself once what it saved is on origin");
  expect([docOf(checkout.record, path), started.length]).toEqual([doc, 1]);
});

test("a session that wrote again after it ended keeps its document", () => {
  const written = (lastWriteAt: string) => viewOf({ [sessionDocPath(ref)]: sessionDoc({ ref, host, who: "spec-tests", lastWriteAt }) });
  const plan = () => endPlan({ ref, host, who: "spec-tests" }, now);
  expect(plan()(written("2026-12-11T11:59:00Z"))).toHaveProperty("ops");
  expect(plan()(written("2026-12-11T12:01:00Z"))).toHaveProperty("refused");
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

