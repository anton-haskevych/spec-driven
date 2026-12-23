import { afterEach, beforeEach, expect, test } from "bun:test";
import { phaseCommand } from "../commands/phase";
import { questionCommand } from "../commands/question";
import { joinedCheckout, phaseDeps } from "./command-deps";
import { recordPhaseOf } from "./fake-record";
import { phaseDoc, task } from "./record-factories";
import { createTree, type Tree } from "./tree";

const NOW = new Date("2026-11-13T10:00:00+00:00");
let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

function questions() {
  const checkout = joinedCheckout(tree);
  const deps = phaseDeps({ ...checkout, env: { CLAUDE_CODE_SESSION_ID: "s1" }, now: () => NOW });
  const run = (...args: string[]) => questionCommand(tree.root, args, deps);
  return { run, record: checkout.record };
}

test("a question asked on a phase is listed, answered once by id, and then off the open list", async () => {
  const { run } = questions();
  expect(await run("ask", "alpha", "3", "Ship today?", "--recommend", "yes")).toContain('question: q1 open on phase 3 — "Ship today?" · recommend: yes · saved here, not sent yet\nHand off');
  expect(await run("list")).toBe('q1 · alpha · phase 3 — "Ship today?" · recommend: yes · asked 2026-11-13T10:00:00+00:00 by s1\nquestion: 1 open across 1 spec');
  const answered = await run("answer", "alpha", "q1", "yes, today");
  expect(answered).toMatch(/question: q1 answered on phase 3: "yes, today" \(.+\) · saved here, not sent yet$/);
  expect(await run("answer", "alpha", "q1", "no")).toEndWith('question answer: q1 was answered 2026-11-13T10:00:00+00:00 by spec-tests: "yes, today"');
  expect(await run("list")).toBe("question: none open on the board");
  expect(await run("list", "--all")).toContain('· answered 2026-11-13T10:00:00+00:00 by ');
});

test("a stale answer leaves the question open for an answer by phase", async () => {
  const { run, record } = questions();
  expect(await run("ask", "alpha", "2", "Which copy?")).toContain('question: q1 open on phase 2 — "Which copy?"');
  const before = record.tip;
  expect(await run("answer", "alpha", "q1", "wrong", "--if-version", "0".repeat(40))).toStartWith("answer: refused, nothing written. specs/alpha/questions/q1.json changed while it was written");
  expect(record.tip).toBe(before);
  expect(await run("answer", "alpha", "2", "the short one")).toMatch(/^question: q1 answered on phase 2: "the short one"/m);
});

test("the park asks a gate question; the tick takes its evidence from the answer", async () => {
  const checkout = joinedCheckout(tree, [
    phaseDoc({ id: "4", gate: "design", tasks: [task({ id: "4.1", text: "Gate: design agreed with Anton", gate: true }), task({ id: "4.2", text: "build" })] }),
  ]);
  const deps = phaseDeps({ ...checkout, env: { CLAUDE_CODE_SESSION_ID: "s2" }, now: () => NOW });
  const phase = (...args: string[]) => phaseCommand(tree.root, args, deps);
  expect(await phase("tick", "alpha", "4", "4.1")).toEndWith('phase tick: "Gate: design agreed with Anton" records an approval; answer its gate question (phase unpark) or tick it with --evidence "<who approved, when>"');
  expect(await phase("park", "alpha", "4", "Is the design agreed?", "--recommend", "yes")).toContain('question: q1 open on phase 4 — "Is the design agreed?" · recommend: yes');
  expect(await phase("unpark", "alpha", "4", "agreed, go")).toContain('question: q1 answered on phase 4: "agreed, go"');
  expect(await phase("tick", "alpha", "4", "4.1")).toEndWith('tick: phase 4 · 4.1 done ("agreed, go" — spec-tests, 2026-11-13T10:00:00+00:00) · saved here, not sent yet');
  expect(recordPhaseOf(checkout.record, "alpha", "4")).toMatchObject({ tasks: [{ id: "4.1", done: true, evidence: '"agreed, go" — spec-tests, 2026-11-13T10:00:00+00:00' }, { id: "4.2", done: false }] });
});
