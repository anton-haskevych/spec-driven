import { expect, test } from "bun:test";
import { deliveryNotices } from "../commands/crew/delivery";
import type { TickWorld } from "../commands/crew/tick-world";
import type { UnlandedPhase } from "../crew/landed-work";
import type { PrLookup } from "../pr/gh";
import { specLayout } from "../pr/groups";
import { heldClaim, phaseEdges, phaseState } from "./factories";
import { questionDoc } from "./record-factories";

// Two lanes of a finished spec, and F that ships alone.
const phases = [["1", "A"], ["2", "B"], ["3", "F"]].map(([id = "", pr = ""]) => phaseState({ id, done: true, edges: phaseEdges({ declared: true, pr }) }));
const state = { spec: { name: "alpha", dir: "/alpha" }, hasProgress: true, phases };

function notices({ assigned = [], unlanded = [], lookup, ...more }: Partial<TickWorld> & { assigned?: { kind: "execute" | "babysit"; target: string }[]; unlanded?: UnlandedPhase[]; lookup?: () => PrLookup } = {}) {
  const world: TickWorld = { sessions: { ok: true, value: [] }, claims: [], ready: [], states: new Map([["alpha", state]]), layouts: new Map([["alpha", specLayout(state, { cutFrom: "c0ffee", shipAlone: ["F"] })]]), ...more };
  return deliveryNotices({ world, run: { spec: "alpha", runner: "anton", unanswered: [] }, scope: { spec: "alpha" }, assigned: assigned.map((each) => ({ ...each, spec: "alpha" })), unlanded, ...(lookup && { lookup }) });
}
const FINAL = "PR moment: alpha final PR", ALONE = "PR group ready: alpha F → the PR moment";

test("the final PR waits for every lane, and a group that ships alone only for itself", () => {
  expect(notices()).toEqual([ALONE, FINAL]);
  expect(notices({ assigned: [{ kind: "execute", target: "2" }] })).toEqual([ALONE]);
  expect(notices({ assigned: [{ kind: "babysit", target: "f" }] })).toEqual([FINAL]);
  expect(notices({ claims: [heldClaim("live", { spec: "alpha", phase: "1" })] })).toEqual([ALONE]);
  const question = { ...questionDoc({ about: "alpha#3" }), spec: "alpha", version: "v1" };
  expect(notices({ questions: [question] })).toEqual([FINAL]);
});

test("work that has not reached the shared branch is named instead", () => {
  const waiting = notices({ unlanded: [{ spec: "alpha", phase: "2", landed: { kind: "unfinished", missing: "merge-back" } }] });
  expect(waiting).toEqual([ALONE, expect.stringContaining("Waiting for merge-back: alpha 2")]);
});

test("a PR nobody could look up is no moment to open one", () => {
  const held = notices({ lookup: () => ({ kind: "failed", reason: "PR lookup unavailable" }) });
  expect(held).toHaveLength(2);
  for (const line of held) expect(line).toEndWith("held · PR lookup unavailable");
});

test.each([false, true])("a setup or check phase never holds a PR, whether it is finished and still here: %p", (done) => {
  const own = { ...state, phases: [...phases, phaseState({ id: "8", code: false, work: "setup", done }), phaseState({ id: "9", code: false, work: "check", done, edges: phaseEdges({ declared: true, pr: "A" }) })] };
  const world = { states: new Map([["alpha", own]]), layouts: new Map([["alpha", specLayout(own, { cutFrom: "c0ffee", shipAlone: ["F"] })]]) };
  const unlanded = done ? ["8", "9"].map((phase): UnlandedPhase => ({ spec: "alpha", phase, landed: { kind: "unfinished", missing: "finish" } })) : [];
  expect(notices({ ...world, unlanded, assigned: done ? [] : [{ kind: "execute", target: "9" }] })).toEqual([...done ? ["8", "9"].map((id) => expect.stringContaining(`Waiting to finish: alpha ${id} · its documents are not on main`)) : [], ALONE, FINAL]);
});
