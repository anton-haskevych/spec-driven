import { nextGroup } from "../record/next-group";
import { completionProblem, publication } from "../crew/publication";
import { readWritablePlan } from "../plan/state-source";
import { sendPlanning } from "../sync/sender-ports";
import { expect, test } from "bun:test";
import { cardDocPath } from "../cards/paths";
import { pendingFor } from "../close/board";
import type { UnsentChange } from "../record/unsent";
import { gitAt } from "../core/git";
import { afterSender, type Continuation } from "../commands/crew/continuation-plan";
import { prDocPath } from "../plan/kinds";
import { BOARD_LAYOUT, META_PATH, RECORD_LAYOUT } from "../record/layout";
import { createTree, withSettings } from "./tree";
import { fakeCheckout } from "./command-deps";
import { crewDepsOn } from "./crew-fake-deps";
import { fakeChanges, seedRecord, viewOf } from "./fake-record";
import { cardDoc, joinedDocs, phaseDoc, prDoc, releaseRequest, sealedRelease, task } from "./record-factories";

const view = viewOf({
  [cardDocPath("c1")]: cardDoc({ id: "c1", coveredBy: ["alpha#2"] }),
  [cardDocPath("c2")]: cardDoc({ id: "c2", coveredBy: ["other"] }),
});
const saved = (id: number, command: string, args: unknown, held = false): UnsentChange => ({ id, command, args, held, commonDir: "/crm/.git", marker: String(id), madeAt: 0 });

test("only changes to this spec block close, and one that waits for the board is named last", () => {
  const others = [saved(1, "field", { spec: "other", key: "status", value: "active" }), saved(2, "card", { action: "update", id: "c2", fields: { note: "unrelated" } })];
  expect(pendingFor(others, "alpha", view)).toEqual({ ok: true, value: undefined });
  const waits = saved(3, "tick", { spec: "alpha", phase: "2", task: "2.3" }, true);
  expect(pendingFor([...others, waits], "alpha", view)).toEqual({ ok: true, value: { n: 3, state: "waits" } });
  expect(pendingFor([...others, waits, saved(4, "note", { spec: "alpha" })], "alpha", view)).toEqual({ ok: true, value: { n: 4, state: "unsent" } });
});

test("a card change covers a phase by its stored link or by a saved change to that link", () => {
  const changes = [saved(1, "card", { action: "update", id: "c1", fields: { note: "alpha" } }), saved(2, "card", { action: "cover", id: "c2", add: ["beta#3"], remove: ["gamma"] })];
  expect(pendingFor(changes, "alpha", view)).toEqual({ ok: true, value: { n: 1, state: "unsent" } });
  for (const spec of ["beta", "gamma"]) expect(pendingFor(changes, spec, view)).toEqual({ ok: true, value: { n: 2, state: "unsent" } });
  expect(pendingFor(changes, "bet", view)).toEqual({ ok: true, value: undefined });
});

test.each(["card", "cardWork"])("a %s holds what its card covers", (command) => {
  const work = saved(1, command, { action: "work", id: "c1", fields: {}, work: "design" });
  expect(pendingFor([work], "alpha", view)).toEqual({ ok: true, value: { n: 1, state: "unsent" } });
  expect(pendingFor([work], "other", view)).toEqual({ ok: true, value: undefined });
});

test("a change nobody can place can't be ruled out", () => {
  expect(pendingFor([saved(1, "future", {})], "alpha", view)).toEqual({ ok: false, reason: "can't identify the spec for board change #1" });
});

const evidence = "a".repeat(40) + " on origin/feat/checkout";
const tick = { spec: "checkout", phase: "1", task: "1.1", tree: "lane", session: "worker", evidence, unpushed: true, at: "2026-12-28T10:00:00Z" };

test("a same-session retry with different proof must give the sender a reason to retain the conflict", () => {
  const board = viewOf(joinedDocs("checkout", [phaseDoc({ tasks: [task({ done: true, evidence, doneBy: "worker" })] })]));
  const changes = [saved(1, "tick", tick), saved(2, "tickWork", { ...tick, evidence: "b".repeat(40) + " on origin/feat/checkout" })];
  const group = nextGroup(board, changes, { ...sendPlanning, bring: () => ({ kind: "pushed" }) });
  expect(group.drop.map(({ reason }) => reason)).toEqual([undefined, expect.stringContaining("1.1")]);
});

test("a sealed commit and its dependent wait never hide an unsupported hold", () => {
  const board = viewOf(joinedDocs("checkout", [phaseDoc({ tasks: [task(), task({ id: "1.2" })] })],
    { layout: 6, release: releaseRequest({ sealed: sealedRelease() }) }));
  const own = saved(1, "tick", tick, true);
  const behind = saved(2, "tickWork", { ...tick, task: "1.2", evidence: evidence + "-pr-b" }, true);
  const other = { ...saved(3, "future", { spec: "checkout" }, true), problem: "needs upgrade" };
  expect(publication([own, behind], "checkout", board).kind).toBe("clear");
  expect(publication([behind], "checkout", board).kind).toBe("blocked");
  for (const rows of [[own, other], [other, own]]) {
    expect(publication(rows, "checkout", board)).toMatchObject({ kind: "blocked", hold: { text: expect.stringMatching(/#3.*needs upgrade/) } });
  }
});

test("clearing the queue is insufficient without the expected task and evidence, including on later attempts", () => {
  const pending = { ...saved(8, "tickWork", tick), problem: "remote offline" };
  expect(publication([pending], "checkout", view)).toMatchObject({ kind: "pending", hold: { text: expect.stringMatching(/#8.*1\.1.*remote offline/) } });
  const kept = { id: 97, command: "tick", marker: pending.marker, args: JSON.stringify(tick), author: "{}", madeAt: 0, reason: "rejected", shownTo: [] };
  for (const item of [task(), task({ done: true, evidence, unpushed: true }), task({ done: true, evidence: "other" })]) {
    const plan = readWritablePlan(viewOf(joinedDocs("checkout", [phaseDoc({ tasks: [item] })])), "checkout")!;
    expect(completionProblem(plan, [pending], [])?.action).toBe("inspect");
    expect(completionProblem(plan, [], [kept])?.text).toContain("rejected");
    expect(completionProblem(plan, [], [{ ...kept, args: JSON.stringify({ spec: "checkout", task: "1.1" }) }])?.action).toBe("inspect");
  }
});

test("denied publication needs inspection until the destination moves", () => {
  const row = { ...saved(8, "tickWork", tick), deniedAt: "tip", problem: "protected board" };
  const at = (sha: string) => viewOf(joinedDocs("checkout", [phaseDoc()]), { kind: "at", sha });
  expect(publication([row], "checkout", at("tip"))).toMatchObject({ kind: "blocked", hold: { action: "inspect", text: expect.stringContaining("protected board") } });
  expect(publication([row], "checkout", at("peer")).kind).toBe("pending");
});

test("a drained sender cannot credit the worker until origin shows the promised evidence", async () => {
  const tree = createTree();
  try {
    withSettings(tree);
    const { runner, seams, record } = fakeCheckout({ commonDir: tree.root + "/.git" });
    const spec = "checkout";
    const board = (done: boolean) => seedRecord(record, {
      [META_PATH]: { layout: BOARD_LAYOUT },
      ...joinedDocs(spec, [phaseDoc({ tasks: [task(done ? { done, evidence } : {})] })], { layout: RECORD_LAYOUT }),
      [prDocPath(spec, "default")]: prDoc({ group: "default", branch: "feat/checkout" }),
    });
    board(false);
    const unrelated = saved(7, "tick", { ...tick, spec: "other" });
    let pending = [unrelated, saved(8, "tickWork", tick)];
    const waits: number[][] = [];
    const run: Continuation = {
      spec, root: tree.root, git: gitAt(tree.root, runner), deps: crewDepsOn(runner, { seams }),
      crew: { runner: "anton", stopped: () => undefined, sentFor: () => false },
      expected: [], exempt: new Set(),
      changes: { ...fakeChanges(record), waiting: () => ({ ok: true, value: pending }),
        async letLeave(selected) {
          waits.push(pending.filter(selected).map(row => row.id));
          pending = pending.filter(row => !selected(row));
          return [];
        } },
    };
    expect(await afterSender(run)).toMatchObject({ kind: "held", action: "inspect", text: expect.stringContaining("1.1") });
    const tip = board(true);
    expect(await afterSender(run)).toMatchObject({ kind: "ready", tip });
    expect(waits).toEqual([[8]]);
    expect(pending).toEqual([unrelated]);
  } finally { tree.cleanup(); }
});
