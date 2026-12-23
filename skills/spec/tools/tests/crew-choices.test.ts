import { afterEach, expect, test } from "bun:test";
import { realpathSync, unlinkSync } from "node:fs";
import { selectionWorld } from "../commands/crew/tick-ports";
import type { ClosedWork } from "../crew/closed-work";
import { closedWork } from "../crew/closed-work";
import type { Hold } from "../crew/holds";
import type { Worker } from "../crew/rules/crews";
import { planSourceOf } from "../plan/read-plans";
import { boardInputs, NOW, readyRow, specFixture } from "./board-factories";
import { crewChoices } from "./crew-choices";
import { editMarker } from "./edit-markers";
import { phaseEdges, phaseState } from "./factories";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc, task } from "./record-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree | undefined;
afterEach(() => { tree?.cleanup(); tree = undefined; });

const question = (spec: string) => ({ ...questionDoc({ id: "q1", about: `${spec}#1` }), spec, version: "v1" });
const ended = (target: string): Worker => ({ id: "w" + target, project: "crm", run: "r", host: "claude", kind: "execute", spec: "alpha", target, title: "alpha execute " + target, madeAt: 0, state: "ended", closing: {} });
const after = (...workers: Worker[]): ClosedWork => closedWork({ ok: true, value: workers }, []);

test("an incomplete plan can't start the work that depends on it, and other work starts", () => {
  const plans = planSourceOf({ kind: "read", live: true, view: viewOf({ ...joinedDocs("alpha", [phaseDoc()], { phases: ["1", "2"] }), ...joinedDocs("beta", [phaseDoc()]) }) });
  const { starts, text } = crewChoices({ plans, ready: ["alpha", "beta"].map((spec) => readyRow({ spec })) });
  expect(starts).toEqual(["beta 1"]);
  expect(text).toContain("alpha 1 held");
});

test("the same question number in two specs holds each its own phase, and nobody else's work is offered", () => {
  const names = ["alpha", "beta", "other", "ready", "unsafe"];
  const nodes = new Map(names.map((name) => [name, specFixture(name, { phases: [phaseState()], meta: name === "other" ? { owner: "somebody" } : {} }).node]));
  const questions = [...["alpha", "beta", "other"].map(question), { ...question("ready"), answer: { by: "runner", at: "today", text: "Done" } }];
  const { starts, questions: open } = crewChoices({ nodes, questions, ready: names.map((spec) => readyRow({ spec, safe: spec !== "unsafe" })) });
  expect(starts).toEqual(["ready 1"]);
  expect(open.map(({ spec, id }) => `${spec} ${id}`)).toEqual(["alpha q1", "beta q1"]);
});

test("a phase that was given back half done goes on only from a published plan, with its approval still open", () => {
  const tasks = ["8b.1", "8b.2", "8b.3"].map((id, i) => task({ id, done: i === 0, gate: i === 2, ...(i === 0 && { evidence: "a".repeat(40) }) }));
  const docs = joinedDocs("alpha", [phaseDoc({ id: "8b", tasks, handoff: { by: "s", at: "2026-12-17T20:00:00Z", note: "Resume caller" } })]);
  const { node, state } = specFixture("alpha", { phases: [phaseState({ id: "8b" })] });
  const from = (live: boolean) => crewChoices({ nodes: new Map([["alpha", node]]), states: new Map([["alpha", state]]), plans: planSourceOf({ kind: "read", live, view: viewOf(docs) }) }, { spec: "alpha", closed: after(ended("8b")) }).starts;
  expect(from(false)).toEqual([]);
  expect(from(true)).toEqual(["alpha 8b"]);
});

test.each(["2", "alpha#2", "alpha#1-2"])("a board edit is waited for only by work that could start (needs %s)", (need) => {
  const files = tree = createTree("crew-choices-");
  const phase = (id: string, pr: string, needs: string[] = [], done = false, code = true) => phaseState({ id, code, done, edges: phaseEdges({ declared: true, pr, needs }) });
  const spec = specFixture("alpha", { phases: [phase("1", "A", [], true), phase("2", "A", [], true), phase("3", "B", [need]), phase("4", "C", [], false, false)] });
  spec.node.specBranch = { cutFrom: "main", shipAlone: [] };
  const world = selectionWorld(boardInputs([spec], { sessions: { ok: true, value: [] } }), NOW);
  const marker = editMarker(files, "alpha", "1");
  const choose = (busy: string[], slots = 1) => crewChoices(world, { spec: "alpha", root: realpathSync(files.root), slots, closed: after(ended("3")),
    awaited: busy.map((id) => ({ spec: "alpha", phase: id, reason: "still running" })),
    holds: busy.map((id): Hold => ({ source: "worker", target: { kind: "execute", spec: "alpha", id }, liveness: { kind: "running" } })) });
  expect(choose(["2"]).edits.size).toBe(0);
  expect(choose([], 0).edits.size).toBe(0);
  expect(choose([]).edits.size).toBe(1);
  unlinkSync(marker);
  expect(choose(["2"]).starts).toEqual([]);
  expect(choose([]).starts).toEqual(["alpha 3"]);
});

test("a crew that is pausing or has no runner names what waits for it", () => {
  const closed = after(ended("1"));
  const { node, state } = specFixture("alpha", { phases: [phaseState()] });
  const board = { nodes: new Map([["alpha", node]]), states: new Map([["alpha", state]]), ready: [readyRow()] };
  expect(crewChoices(board, { spec: "alpha", closed, paused: true, run: { state: "paused" } })).toMatchObject({ starts: [], text: "Relaunch held (pausing): alpha 1" });
  expect(crewChoices(board, { spec: "alpha", closed, run: { runner: undefined } })).toMatchObject({ starts: [], text: expect.stringContaining("can't tell who runs this crew") });
});
