import { describe, expect, test } from "bun:test";
import { INVALID_OWNER } from "../core/people";
import { eligiblePicks, firstPicks, groupKey, workKey, type PickInputs } from "../crew/pick";
import { specLayout, type SpecLayout } from "../pr/groups";
import { actionLines, nextAction } from "../crew/tick-step";
import type { SpecState } from "../core/spec-state";
import type { Agent } from "../sessions/agents";
import { readyRow } from "./board-factories";
import { phaseState } from "./factories";

const worker = { spec: "checkout", sub: "execute", phase: "3" };
const babysitter = { spec: "checkout", sub: "babysit", group: "B" };
const agent = (state: Agent["state"], waitingFor?: string): Agent => ({ id: "a1", sessionId: "a1-0", cwd: "/t", kind: "background", state, ...(waitingFor ? { waitingFor } : {}) });
const entry = { id: "a1", title: "checkout execute 3", at: "2026-10-12T21:00:00-07:00" };

const pickRows = (input: PickInputs) => firstPicks(eligiblePicks(input), input.slots);

describe("nextAction", () => {
  test("a running worker: blocked on a prompt → attach; its turn ended → hand off; anything else → wait", () => {
    expect(nextAction(worker, agent("blocked", "permission prompt"))).toEqual({ kind: "attach", waitingFor: "permission prompt" });
    for (const state of ["blocked", "done"] as const) expect(nextAction(worker, agent(state))).toEqual({ kind: "hand-off" });
    for (const job of [agent("working"), agent("unknown"), undefined]) expect(nextAction(worker, job)).toEqual({ kind: "wait" });
  });

  test("a running babysitter that ended its turn waits for CI", () => {
    expect(nextAction(babysitter, agent("blocked"))).toEqual({ kind: "wait" });
  });

  test("attach and hand-off print the line the overseer acts on", () => {
    expect(actionLines(entry, { kind: "attach", waitingFor: "permission prompt" })).toEqual(["Needs you: checkout execute 3 · a1 waits on permission prompt → claude attach a1"]);
    expect(actionLines(entry, { kind: "hand-off" })).toEqual(['Hand off now → SendMessage "checkout execute 3" (a1 ended its turn on text)']);
  });
});

describe("picks for free slots", () => {
  const states = new Map<string, SpecState>([["tasks", { spec: { name: "tasks", dir: "/s" }, hasProgress: true, phases: [phaseState({ id: "1", code: false })] }]]);

  test("takes execute rows in board order, one per spec, up to the free slots", () => {
    const ready = [readyRow({ spec: "a", phase: "1" }), readyRow({ spec: "a", phase: "2" }), readyRow({ spec: "b", phase: "4" }), readyRow({ spec: "c", phase: "1" })];
    expect(pickRows({ ready, states, busy: new Set(), unanswered: [], slots: 2, me: "anton", layouts: new Map(), awaited: [] })).toEqual([{ spec: "a", phase: "1" }, { spec: "b", phase: "4" }]);
  });

  test("skips prep rows, busy trees, worktree-only rows, task phases, specs with a worker and unanswered questions", () => {
    const ready = [
      readyRow({ spec: "p", next: "prep" }),
      readyRow({ spec: "busy", phase: "1", treeBusy: "after busy 0 (s)" }),
      readyRow({ spec: "wt", phase: "1", readyIn: { workspace: "/w", needs: ["0"] } }),
      readyRow({ spec: "branch", phase: "1", onlyOn: "feat/x" }),
      readyRow({ spec: "tasks", phase: "1" }),
      readyRow({ spec: "running", phase: "2" }),
      readyRow({ spec: "asked", phase: "5" }),
      readyRow({ spec: "free", phase: "7" }),
    ];
    expect(pickRows({ ready, states, busy: new Set(["running"]), unanswered: [{ id: "q1", spec: "asked", phase: "5" }], slots: 5, me: "anton", layouts: new Map(), awaited: [] })).toEqual([{ spec: "free", phase: "7" }]);
  });

  test("takes only rows owned by the crew's runner or by nobody; a malformed owner goes to no one", () => {
    const ready = [
      readyRow({ spec: "theirs", phase: "1", owner: "taras" }),
      readyRow({ spec: "broken", phase: "1", owner: INVALID_OWNER }),
      readyRow({ spec: "mine", phase: "2", owner: "anton" }),
      readyRow({ spec: "shared", phase: "3" }),
    ];
    expect(pickRows({ ready, states, busy: new Set(), unanswered: [], slots: 5, me: "Anton Haskevych", layouts: new Map(), awaited: [] })).toEqual([{ spec: "mine", phase: "2" }, { spec: "shared", phase: "3" }]);
  });
});

describe("lanes in spec-branch mode", () => {
  const lanes: SpecState = {
    spec: { name: "checkout", dir: "/s" },
    hasProgress: true,
    phases: [
      phaseState({ id: "1", done: true, edges: { declared: true, needs: [], needsMerged: [], needsDeployed: [], sameFilesAs: [], pr: "A" } }),
      phaseState({ id: "2", edges: { declared: true, needs: [], needsMerged: [], needsDeployed: [], sameFilesAs: [], pr: "A" } }),
      phaseState({ id: "3", edges: { declared: true, needs: ["1"], needsMerged: [], needsDeployed: [], sameFilesAs: [], pr: "B" } }),
      phaseState({ id: "4", edges: { declared: true, needs: [], needsMerged: [], needsDeployed: [], sameFilesAs: [], pr: "C" } }),
    ],
  };
  const states = new Map([["checkout", lanes]]);
  const on: ReadonlyMap<string, SpecLayout> = new Map([["checkout", specLayout(lanes, { cutFrom: "c0ffee", shipAlone: [] })]]);
  const off: ReadonlyMap<string, SpecLayout> = new Map([["checkout", specLayout(lanes)]]);
  const ready = ["2", "3", "4"].map((phase) => readyRow({ spec: "checkout", phase }));
  const pick = (layouts: ReadonlyMap<string, SpecLayout>, busy: string[] = [], launched: Array<{ spec: string; phase: string }> = []) =>
    pickRows({ ready, states, busy: new Set(busy), unanswered: [], slots: 5, me: "anton", layouts, awaited: launched.map(row => ({ ...row, reason: "" })) }).map((row) => row.phase);

  test("groupKey is one per lane in the mode and one per spec outside it", () => {
    expect(groupKey("checkout", "B", on.get("checkout"))).toBe("checkout#B");
    expect(groupKey("checkout", "B", off.get("checkout"))).toBe("checkout");
    expect(groupKey("checkout", "B", undefined)).toBe("checkout");
    expect(workKey({ spec: "checkout", phase: "3" }, states, on)).toBe("checkout#B");
  });

  test("one worker per lane, lanes side by side; outside the mode one per spec", () => {
    expect(pick(on)).toEqual(["2", "3", "4"]);
    expect(pick(on, ["checkout#A"])).toEqual(["3", "4"]);
    expect(pick(off)).toEqual(["2"]);
  });

  test("a row needing a phase whose lane worker hasn't closed out waits; once it has, it goes", () => {
    expect(pick(on, ["checkout#A"], [{ spec: "checkout", phase: "1" }])).toEqual(["4"]);
    expect(pick(on, [], [])).toContain("3");
  });
});
