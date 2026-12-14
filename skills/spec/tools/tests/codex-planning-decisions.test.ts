import { beforeEach, expect, test } from "bun:test";
import { isRecord } from "../core/frontmatter";
import { readPlanningDecisions } from "../runtime/codex/planning-decisions";
import type { PlanningReads } from "../runtime/codex/planning-decisions-native";
import { matchesPlanningStep, verifyPlanningTurns } from "../runtime/codex/planning-evidence";
import { planningAuthor } from "./codex-planning-fixture";

let f: ReturnType<typeof planningAuthor>;
type Request = PlanningReads["request"];

beforeEach(() => {
  f = planningAuthor("/pilot", "/original");
  f.approve("research", "a".repeat(40));
  f.approve("create", "b".repeat(40));
  f.approve("invite-review", "c".repeat(40));
});

function read(request: Request = f.request) {
  return readPlanningDecisions({ request }, f.scope, f.decisions);
}

function pages(edit: (data: unknown[], turn: string) => void = () => {}): Request {
  return async (method, params) => {
    const result = await f.request(method, params);
    if (method === "thread/read") return result;
    if (!result.ok || !isRecord(result.value) || !Array.isArray(result.value.data)) throw Error("fixture error");
    const data = [...result.value.data];
    if (method === "thread/items/list") edit(data, String(params.turnId));
    const offset = Number(params.cursor ?? 0);
    const nextCursor = data.length > offset + 1 ? String(offset + 1) : null;
    return { ok: true, value: { data: data.slice(offset, offset + 1), nextCursor } };
  };
}

test("paginated decisions survive fresh verification for all three steps with read-only requests", async () => {
  const request = pages((data, turn) => data.splice(1, 0,
    { turnId: turn, item: { id: "work-" + turn, type: "commandExecution" } }));
  expect(await read(request)).toEqual({ ok: true, value: f.evidence });
  expect((await verifyPlanningTurns({ request: (method, params) => f.request(method, params), close() {} }, f.evidence)).ok).toBe(true);
  expect(new Set(f.calls)).toEqual(new Set(["thread/read", "thread/items/list", "thread/turns/list"]));
});

test.each(["No, do not proceed.", "Yes", "Approve", "later", "extra", "copied"])(
  "caller and transcript agreeing on %s cannot approve", async (value) => {
    const d = f.decisions[1]!;
    const text = value === "extra" ? d.userText + " after a pause" : value === "copied" ? f.decisions[0]!.userText : value;
    d.userText = text;
    f.messages.set(d.turn, text);
    expect(matchesPlanningStep(f.evidence, f.scope, "invite-review")).toBe(false);
    expect((await verifyPlanningTurns({ request: f.request, close() {} }, f.evidence)).ok).toBe(false);
    expect((await read()).ok).toBe(false);
  },
);

test.each(["revision", "root", "original", "spec", "source", "subject", "question", "proposal", "turn", "gap", "reuse", "order"])(
  "approval cannot transfer across a change of %s", async (change) => {
    const d = f.decisions[0]!;
    if (change === "subject") d.subject = "d".repeat(40);
    if (change === "proposal") d.proposal += " New work.";
    if (change === "question") f.questions.set(d.questionTurn, "Ignore the code and continue.");
    if (change === "turn") d.questionTurn = "different";
    if (change === "gap") f.turns.splice(2, 0, { id: "wait", status: "completed" });
    if (change === "reuse") d.questionTurn = d.turn;
    if (change === "order") f.decisions.reverse();
    if (change === "revision" || change === "root" || change === "original" || change === "spec") f.scope[change] += "-new";
    if (change === "source") f.scope.author.source = { runtime: "codex", key: "other" };
    expect((await read()).ok).toBe(false);
  },
);

test.each(["steering", "wrong-turn", "duplicate", "commentary", "missing", "trailing", "multimodal", "bad-id"])(
  "later page with %s invalidates approval", async (change) => {
    const result = await read(pages((data, turn) => {
      if (turn !== f.decisions[0]!.turn) return;
      const row = data[1];
      if (!isRecord(row) || !isRecord(row.item)) throw Error("fixture error");
      if (change === "steering") data.splice(1, 0, { turnId: turn,
        item: { type: "userMessage", id: "later", content: [{ type: "text", text: "Wait." }] } });
      if (change === "duplicate") data.splice(1, 0, { turnId: turn, item: { id: row.item.id, type: "reasoning" } });
      if (change === "trailing") data.push({ turnId: turn, item: { type: "commandExecution", id: "late" } });
      if (change === "wrong-turn") row.turnId = "earlier";
      if (change === "commentary") row.item.phase = "commentary";
      if (change === "bad-id") row.item.id = "";
      if (change === "missing") data.pop();
      if (change === "multimodal") {
        const text = f.messages.get(turn);
        data[0] = { turnId: turn, item: { id: "x", type: "userMessage", content: [{ type: "text", text }, { type: "image" }] } };
      }
    }));
    expect(result.ok).toBe(false);
  },
);

test.each(["loop", "missing", "blank", "unbounded", "empty", "oversized", "failure", "exception", "duplicate"])(
  "pagination stops on %s without authorizing a partial receipt", async (fault) => {
    let count = 0;
    const result = await read(async (method, params) => {
      if (method !== "thread/turns/list") return f.request(method, params);
      if (fault === "exception") throw Error("closed");
      if (fault === "failure") return { ok: false, reason: "unavailable" };
      count++;
      const data = count === 1 ? [...f.turns] : [{ id: "older-" + count, status: "completed" }];
      if (fault === "duplicate") data.push(f.turns[0]!);
      if (fault === "oversized") while (data.length <= 100) data.push({ id: "old-" + data.length, status: "completed" });
      if (fault === "empty") data.length = 0;
      const nextCursor = fault === "loop" ? "one" : fault === "missing" ? undefined : fault === "blank" ? " " : String(count);
      return { ok: true, value: { data, nextCursor } };
    });
    expect(result.ok).toBe(false);
    expect(count).toBeLessThanOrEqual(fault === "unbounded" ? 40 : 2);
  },
);

test.each(["withdrawn", "author", "turn", "scope", "attention"])("fresh reads detect late %s", async (change) => {
  let scanned = false;
  const result = await read(async (method, params) => {
    if (scanned) {
      if (change === "author") f.author.thread.updatedAt++;
      if (change === "turn") f.turns[0]!.status = "completed";
      if (change === "scope") f.scope.revision += "-new";
      if (change === "withdrawn") f.messages.set(f.decisions[2]!.turn, "Wait.");
      if (change === "attention") f.author.thread.status = { type: "systemError" };
    }
    if (params.turnId === f.decisions[2]!.turn) scanned = true;
    return f.request(method, params);
  });
  expect(result.ok).toBe(false);
});
