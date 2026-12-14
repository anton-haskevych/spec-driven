import { expect, test } from "bun:test";
import { reviewDecisions, type ReviewTurn } from "../runtime/codex/review-entry-decisions";
import type { Pickup } from "../runtime/codex/pickup-state";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { nativeThread } from "./codex-fixture";

const pickup: Pickup = {
  schema: 2, mode: "review", cwd: "/pilot", original: "/original", root: "/package", spec: "checkout",
  revision: "candidate", outgoing: "author", successor: "owner", orientation: "first", head: "a".repeat(40),
};
const reports = { seats: [], batches: [], reports: [{ role: "council-1", text: "Check rounding." }] };
const fork = "Round or truncate? Rounding keeps parity. Truncating changes totals.";
const row = "- answered | " + fork + " | Round";
const record = (line: string) => "## Forks put to the user\n\n" + line + "\n\n## Findings\n";

function fixture() {
  const turns: ReviewTurn[] = [{ id: "first", input: "review" }];
  const owner = nativeThread("owner", pickup.cwd);
  const live = { thread: { ...owner.thread, status: { type: "active", activeFlags: [] } } };
  const rpc: ProbeRpc = {
    close() {},
    async request(method, params) {
      expect(params.threadId).toBe("owner");
      if (method === "thread/read") return { ok: true, value: live };
      if (method === "thread/turns/list") {
        const data = turns.map(({ id }, i) => ({ id, status: i === turns.length - 1 ? "inProgress" : "completed" })).reverse();
        return { ok: true, value: { data, nextCursor: null } };
      }
      if (method !== "thread/items/list") throw Error("unexpected RPC");
      const turn = turns.find(t => t.id === params.turnId)!;
      const data = [
        { id: "user", type: "userMessage", content: [{ type: "text", text: turn.input }] },
        ...turn.final ? [{ id: "final", type: "agentMessage", phase: "final_answer", text: turn.final }] : [],
      ].map(item => ({ item, turnId: turn.id }));
      return { ok: true, value: { data, nextCursor: null } };
    },
  };
  const start = () => reviewDecisions(pickup, turns);
  const respond = (question: string, input: string) => {
    turns.at(-1)!.final = question;
    turns.push({ id: "answer-" + turns.length, input });
  };
  return { rpc, start, respond, turns };
}

test("a specialist receipt or a draft cannot answer a user fork", async () => {
  const { start, rpc } = fixture();
  const d = start();
  expect(d.ask("council", [fork], reports)).toContain(fork);
  expect(d.matches(record(row))).toBeFalse();
  const none = start();
  expect(none.matches(record(row))).toBeFalse();
  expect(none.matches(record("- none"))).toBeTrue();
  await none.verify(rpc);
});

test("council and synthesis decisions bind to consecutive native turns and the exact review", async () => {
  const { start, respond, rpc } = fixture();
  respond(start().ask("council", [fork], reports)!, "answered | Round");
  const d = start();
  expect(d.ask("council", [fork], reports)).toBeUndefined();
  await d.verify(rpc);
  const next = "Ship both discounts or keep the old rule?";
  respond(d.ask("specialists", [next], reports)!, "deferred | Keep this open");
  const all = start();
  all.ask("council", [fork], reports);
  all.ask("specialists", [next], reports);
  await all.verify(rpc);
  const text = record(row + "\n- deferred | " + next + " | Keep this open");
  expect(all.matches(text)).toBeTrue();
  for (const changed of [text.replace("Round\n", "Truncate\n"), text.replace("deferred", "answered"), text + record("- none")])
    expect(all.matches(changed)).toBeFalse();
  expect(() => start().ask("council", [fork], { ...reports, reports: [] })).toThrow();
  expect(() => start().ask("specialists", [fork], reports)).toThrow();
  expect(() => start().ask("council", ["Different question"], reports)).toThrow();
  await expect(start().verify(rpc)).rejects.toThrow();
});

test.each(["yes", "answered | ", "answered | A | B", "deferred", "pending | Later", "answered | <!-- -->", "answered | A\nanswered | B"])(
  "ambiguous reply %j is not a decision", input => {
    const { start, respond } = fixture();
    respond(start().ask("council", [fork], reports)!, input);
    expect(() => start().ask("council", [fork], reports)).toThrow();
  });

test("a changed user message on native reread invalidates the decision", async () => {
  const { start, rpc, turns, respond } = fixture();
  respond(start().ask("council", [fork], reports)!, "delegated | Your call");
  const d = start();
  d.ask("council", [fork], reports);
  turns[1]!.input = "Do not proceed";
  await expect(d.verify(rpc)).rejects.toThrow();
});

test("the review cannot hide a negation from the user's answer with Markdown", () => {
  const { start, respond } = fixture();
  respond(start().ask("specialists", [fork], reports)!, "answered | Do not change");
  const d = start();
  d.ask("specialists", [fork], reports);
  expect(d.matches(record("- answered | " + fork + " | Do ~~not~~ change"))).toBeFalse();
});

test.each([
  ["Please round.", "answered"], ["I prefer truncate", "answered"], ["Your call.", "delegated"],
  ["Leave it open for now.", "deferred"],
])("preserve the words of the reviewer decision %s", async (input, status) => {
  const { start, respond, rpc } = fixture();
  const question = start().ask("council", [fork], reports)!;
  expect(question).not.toMatch(/Review check|answered \|/);
  respond(question, input!);
  const d = start();
  d.ask("council", [fork], reports);
  await d.verify(rpc);
  expect(d.rows).toEqual([status + " | " + fork + " | " + input]);
});

test.each(["Use both", "Round and truncate", "No", "Round? Wait", "Stop", "Not sure"])(
  "a pending fork stays open for %s", input => {
    const { start, respond } = fixture();
    respond(start().ask("specialists", [fork], reports)!, input);
    expect(() => start().ask("specialists", [fork], reports)).toThrow();
  });
