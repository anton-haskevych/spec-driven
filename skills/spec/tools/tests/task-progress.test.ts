import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { closeTask } from "../plan/ops/tick";
import { pickupPhase, taskApproval, verifiedTick } from "../runtime/task-progress";
import { sessionDocPath } from "../sessions/session-doc";
import { viewOf } from "./fake-record";
import { questionDocPath } from "../plan/kinds";
import { joinedDocs, phaseDoc, questionDoc, sessionDoc, specDoc, task } from "./record-factories";

const cwd = "/work/alpha";
const target = { spec: "alpha", phase: "1", task: "1.1" };
const actor = { ref: { source: LOCAL_CODEX, id: "editor" }, host: "machine" };
const evidence = "tests/alpha.ts";
const editor = { actor, cwd, evidence };
const first = task();
const next = task({ id: "1.2", text: "Verify" });
const row = phaseDoc({ tasks: [first, next] });
const original = { spec: specDoc({ name: "alpha" }), phases: [row] };
const done = closeTask(first, { actor, session: actor.ref.id, tree: "alpha", evidence, at: "2026-12-12T16:00:00Z" });
const updated = { ...row, tasks: [done, next] };

test("only the original plan and exact prior completions by the held actor survive pickup", () => {
  expect(pickupPhase(original, original, updated, editor)).toEqual(row);
  expect(pickupPhase(original, { ...original, spec: { ...original.spec, planVersion: 2 } }, row, editor)).toBeUndefined();
  for (const tasks of [[next, first], [first], [{ ...done, doneBy: "other" }, next],
    [{ ...first, text: "Replaced" }, next], [{ ...done, unpushed: true }, next]]) {
    expect(pickupPhase(original, original, { ...row, tasks }, editor)).toBeUndefined();
  }
});

test("an exact readback covers evidence, actor, adjacent tasks, registration version and unrelated documents", () => {
  const stamp = sessionDocPath(actor.ref);
  const registration = sessionDoc({ ...actor, spec: "alpha", tree: "alpha", planVersion: 1 });
  const view = (phase: typeof row, version = 1, text = "preserve") => viewOf({
    ...joinedDocs("alpha", [phase]), [stamp]: { ...registration, planVersion: version }, other: { text },
  });
  const before = view(row);
  expect(verifiedTick(before, view(updated), target, editor)).toEqual(updated);
  for (const after of [before, view(updated, 2), view(updated, 1, "changed"),
    view({ ...updated, tasks: [done, { ...next, done: true }] }),
    view({ ...updated, tasks: [{ ...done, evidence: "other.ts" }, next] })]) {
    expect(verifiedTick(before, after, target, editor)).toBeUndefined();
  }
  expect(verifiedTick(before, view(updated), target, { ...editor, actor: { ...actor, host: "other" } })).toBeUndefined();
});

test("a missing answer or a decision against another gate version cannot authorize a task", () => {
  const gate = questionDoc({ kind: "gate", about: "alpha#1:1.1" });
  const path = questionDocPath("alpha", gate.id);
  expect(taskApproval(viewOf({ [path]: gate }), { ...original, questions: [gate] }, "1", "1.1")).toBeUndefined();
  const changed = { ...gate, answer: { text: "Approve this gate", by: "reviewer", at: "2026-12-12T16:00:00Z",
    approvedVersion: "a".repeat(40) } };
  expect(taskApproval(viewOf({ [path]: changed }), { ...original, questions: [changed] }, "1", "1.1")).toBeUndefined();
});
