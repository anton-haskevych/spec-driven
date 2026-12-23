import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { sessionCommand } from "../commands/session";
import { tickPlan } from "../plan/ops/tick";
import { planMemoryFor } from "../plan/plan-version";
import { recordWorld, saveChangeOf, saveRecordChange } from "../plan/record-send";
import { legacyClaudeRef } from "../sessions/own";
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
  expect(planMemoryFor(env, dir)).toBeUndefined();
  expect(await saveRecordChange(world, "tick", tick, tickPlan(tick))).toMatchObject({ kind: "refused" });
  expect(checkout.record.tip).toBe(tip);
  expect(world.changes?.waiting()).toEqual({ ok: true, value: [] });
});

test("a session that ended isn't brought back by its own last change", async () => {
  const checkout = fakeCheckout({ commonDir: dir });
  seedRecord(checkout.record, docs);
  const deps = phaseDeps({ ...checkout, now: () => new Date(), env: { CLAUDE_CODE_SESSION_ID: ref.id } });
  const world = recordWorld(dir, deps);
  seedRecord(checkout.record, { [sessionDocPath(ref)]: sessionDoc({ ref, host, who: "spec-tests", lastWriteAt: "2026-12-11T12:00:00Z" }) });
  expect(saveChangeOf(world, "tick", { ...tick, actor }, tickPlan({ ...tick, actor }))?.kind).toBe("saved");
  expect(await sessionCommand(dir, ["end"], deps)).toContain("is removed");
  expect(docOf(checkout.record, sessionDocPath(ref))).toBeUndefined();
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

