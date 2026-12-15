import { afterEach, beforeEach, expect, test } from "bun:test";
import { assignmentOutput } from "../runtime/codex/review-assignment";
import { nativeThread } from "./codex-fixture";
import { message } from "./codex-reviewer-receipts-fixture";
import { localFindings, type ReadLocalApproval } from "./managed-review-local";
import { managedResult } from "./managed-review-origin-fixture";
import { reviewProjects } from "./review-package";

const reviewTree = reviewProjects();
let tree: ReturnType<typeof reviewTree>;
beforeEach(() => { tree = reviewTree(); });
afterEach(() => tree.cleanup());

test("Claude receives findings after nine command assignments without exposing private delivery evidence", async () => {
  const f = await managedResult(tree, true, "published", true);
  expect(f.panel.reports).toHaveLength(9);
  const received = await f.receive();
  expect(received).toMatchObject({ ok: true, value: { kind: "findings", artifact: f.record } });
  expect(JSON.stringify(received)).not.toContain("review-assignment.ts");
  for (const id of f.assignments.values()) expect(f.calls).toContain("thread/items/list " + id);
});

test.each(["council-1", "b"])("Claude composition requires the exact command and complete output for %s", async id => {
  const f = await managedResult(tree, false, "plan", true);
  const first = f.rows.get(id)![0]!;
  const original = first.item;
  const { command, aggregatedOutput } = original;
  if (typeof command !== "string" || typeof aggregatedOutput !== "string") throw Error("Expected assignment command");
  let synthesized = false;
  f.ports.synthesize = async () => { synthesized = true; return { ok: true, value: f.record }; };
  for (const patch of [
    { command: command + " && true" }, { aggregatedOutput: aggregatedOutput.slice(0, -1) },
    { aggregatedOutput: aggregatedOutput + "\n" }, { outputTruncated: true }, { exitCode: 1 },
    { aggregatedOutput: aggregatedOutput.replace('"child":"' + id + '"', '"child":"other"') },
    { type: "agentMessage", phase: "commentary", text: aggregatedOutput },
  ]) {
    first.item = { ...original, ...patch };
    expect((await f.compose()).ok).toBeFalse();
  }
  first.item = original;
  expect(synthesized).toBeFalse();
  expect((await f.compose()).ok).toBeTrue();
});

test.each(["council-2", "e"])("missing or ambiguous native reports for %s cannot reach synthesis", async id => {
  const f = await managedResult(tree, false, "plan", true);
  let synthesized = false;
  f.ports.synthesize = async () => { synthesized = true; return { ok: true, value: f.record }; };
  const rows = f.rows.get(id)!;
  const report = rows.pop()!;
  expect((await f.compose()).ok).toBeFalse();
  rows.push({ ...report, item: message(" ") });
  expect((await f.compose()).ok).toBeFalse();
  rows.pop();
  rows.push(report, { ...report, item: { ...report.item, id: "duplicate" } });
  expect((await f.compose()).ok).toBeFalse();
  rows.pop();
  const parent = f.rows.get("owner")!;
  const event = parent.find(row => row.item.agentThreadId === id)!;
  parent.splice(1, 0, { ...event, item: { ...event.item, id: "replacement", agentThreadId: "other" } });
  expect((await f.compose()).ok).toBeFalse();
  expect(synthesized).toBeFalse();
});

test("stored council and specialist evidence is checked again even when report text still matches", async () => {
  const f = await managedResult(tree, false, "published", true);
  for (const id of ["council-3", "b"]) {
    const first = f.rows.get(id)![0]!;
    const command = first.item;
    first.item = { ...command, id: "different" };
    expect((await f.receive()).ok).toBeFalse();
    first.item = command;
    const last = f.rows.get(id)!.at(-1)!;
    const report = last.item;
    last.item = { ...report, id: "different" };
    expect((await f.receive()).ok).toBeFalse();
    last.item = report;
  }
  expect((await f.receive()).ok).toBeTrue();
  delete f.panel.reports[0]!.delivery;
  expect((await f.receive()).ok).toBeFalse();
});

test("an assignment receipt cannot substitute for independent child history or a confirmed invitation", async () => {
  const f = await managedResult(tree, false, "plan", true);
  const assignment = f.ports.assignment;
  const delivery = f.panel.reports[0]!.delivery;
  if (!delivery) throw Error("Expected command delivery");
  f.ports.assignment = async task => task.task_name === "council_1" ? { id: "council-1", delivery } : assignment(task);
  const command = f.rows.get("council-1")![0]!;
  const original = command.item;
  command.item = { ...original, aggregatedOutput: delivery.prompt };
  expect((await f.compose()).ok).toBeFalse();
  command.item = original;
  expect((await f.compose()).ok).toBeTrue();
  f.calls.length = 0;
  f.inputs.invitation.read = async () => ({ ok: false, reason: "withdrawn" });
  expect((await f.compose()).ok).toBeFalse();
  expect(f.calls).toEqual([]);
});

test("a direct user message remains bound to the original prompt in a mixed panel", async () => {
  const f = await managedResult(tree, false, "plan", true);
  for (const [id, index] of [["council-1", 0], ["a", 4]] as const) {
    const prompt = f.panel.reports[index]!.delivery!.prompt;
    const first = f.rows.get(id)![0]!;
    const content = [{ type: "text", text: prompt }];
    first.item = { type: "userMessage", id: "direct", content };
    const mixed = await f.compose();
    if (!mixed.ok) throw Error(mixed.reason);
    expect(mixed.value.reports[index]!.delivery).toBeUndefined();
    first.item.content = [{ type: "text", text: prompt + " Extra instructions" }];
    expect((await f.compose()).ok).toBeFalse();
    first.item.content = content;
  }
});

test("an identical council report from a new thread cannot inherit a missing member's local approval", async () => {
  const f = await managedResult(tree, false, "plan", true);
  const { scope, confirm } = localFindings(f.inputs, f.panel);
  const read: ReadLocalApproval = async () => ({ ok: true, value: {
    scope, turn: "approve-local", approved: true, unanswered: false,
  } });
  const role = "council-1";
  const replacement = "reassigned";
  const { pickup, owner } = f.panel.panel;
  const delivery = f.panel.reports[0]!.delivery!;
  const rows = structuredClone(f.rows.get(role)!);
  f.rows.delete(role);
  f.threads.delete(role);
  f.assignments.set(role, replacement);
  const child = nativeThread(replacement, pickup.cwd, owner.id);
  child.thread.forkedFromId = null;
  f.threads.set(replacement, child);
  f.statuses.set(replacement, "completed");
  for (const row of rows) row.turnId = "turn-" + replacement;
  rows[0]!.item.aggregatedOutput = assignmentOutput(pickup, delivery.seat, replacement, delivery.prompt);
  f.rows.set(replacement, rows);
  for (const { item } of f.rows.get(owner.id)!) {
    if (item.agentThreadId === role) item.agentThreadId = replacement;
  }

  // A different panel can be internally consistent, even with the same draft.
  const next = await f.compose();
  if (!next.ok) throw Error(next.reason);
  expect(next.value.draft).toEqual(scope.artifact);
  expect(next.value.result.seats[0]?.id).toBe(replacement);
  Object.assign(f.panel, next.value);
  f.calls.length = 0;
  expect((await confirm(read)).ok).toBeFalse();
  expect(f.calls.some(call => call.endsWith(" " + replacement))).toBeFalse();
  expect(f.runner.calls.some(call => ["add", "commit", "push"].includes(call[1]!))).toBeFalse();
});
