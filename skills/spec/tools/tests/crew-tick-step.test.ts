import { describe, expect, test } from "bun:test";
import { INVALID_OWNER } from "../core/people";
import { eligiblePicks, firstPicks, groupKey, workKey, type PickInputs } from "../crew/pick";
import { specLayout, type SpecLayout } from "../pr/groups";
import { needLines } from "../crew/tick-step";
import { needOf } from "../crew/rules/worker-need";
import type { PhaseState, SpecState } from "../core/spec-state";
import { readyRow } from "./board-factories";
import { phaseEdges, phaseState } from "./factories";

const running = { liveness: { kind: "running" } } as const;
const entry = { id: "a1", title: "checkout execute 3", at: "2026-10-12T21:00:00-07:00" };

const pickRows = (input: PickInputs) => firstPicks(eligiblePicks(input), input.slots);

describe("what the overseer does about a worker that has not ended", () => {
  const lines = (kind: "execute" | "babysit", ...needs: Parameters<typeof needOf>) => needLines(entry, { kind, spec: "alpha", target: "1" }, needOf(...needs));

  test("a dialog → attach; its turn ended → hand off; cannot be judged → wait; anything else → nothing", () => {
    expect(lines("execute", { ...running, waitingFor: "permission prompt" })).toEqual(["Needs you: checkout execute 3 · a1 waits on permission prompt → claude attach a1"]);
    expect(lines("execute", { ...running, turnEnded: true })).toEqual(['Hand off now → SendMessage "checkout execute 3" (a1 ended its turn on text)']);
    expect(lines("execute", { liveness: { kind: "unknown", reason: "no list" } })).toEqual([expect.stringMatching(/^Waiting: checkout execute 3 · cannot be judged: no list/)]);
    for (const quiet of [running, { liveness: { kind: "unknown", reason: "just started", starting: true } } as const]) expect(lines("execute", quiet)).toEqual([]);
  });

  test("a babysitter that ended its turn waits for CI", () => {
    expect(lines("babysit", { ...running, turnEnded: true })).toEqual([]);
  });
});

describe("picks for free slots", () => {
  const states = new Map<string, SpecState>([["tasks", { spec: { name: "tasks", dir: "/s" }, hasProgress: true, phases: [phaseState({ id: "1", code: false })] }]]);

  test("takes execute rows in board order, one per spec, up to the free slots", () => {
    const ready = [readyRow({ spec: "a", phase: "1" }), readyRow({ spec: "a", phase: "2" }), readyRow({ spec: "b", phase: "4" }), readyRow({ spec: "c", phase: "1" })];
    expect(pickRows({ ready, states, busy: new Set(), unanswered: [], slots: 2, me: "anton", layouts: new Map(), awaited: [] })).toEqual([{ spec: "a", phase: "1" }, { spec: "b", phase: "4" }]);
  });

  test("skips prep rows, busy trees, worktree-only rows, phases without a kind, specs with a worker and unanswered questions", () => {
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
    expect(pickRows({ ready, states, busy: new Set(["running"]), unanswered: [{ spec: "asked", phase: "5" }], slots: 5, me: "anton", layouts: new Map(), awaited: [] })).toEqual([{ spec: "free", phase: "7" }]);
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

describe.each([["one shared branch", { cutFrom: "c0ffee", shipAlone: [] }], ["a branch per group", undefined]])("a setup phase in progress, with %s", (_, specBranch) => {
  const edges = (extra: Partial<PhaseState["edges"]> = {}) => phaseEdges({ declared: true, ...extra });
  const phases = [
    phaseState({ id: "1", edges: edges({ pr: "A" }) }), phaseState({ id: "2", edges: edges({ pr: "A", sameFilesAs: ["7"] }) }),
    phaseState({ id: "7", code: false, work: "setup", edges: edges({ pr: "A" }) }), phaseState({ id: "9", code: false, work: "check", edges: edges() }),
  ];
  const state = { spec: { name: "alpha", dir: "/a" }, phases, hasProgress: true };
  const states = new Map([["alpha", state]]), layouts = new Map([["alpha", specLayout(state, specBranch)]]);
  const offer = (phase: string, holder: string, cwd = "/" + holder) => {
    const passed: string[] = [], work = { spec: "alpha", phase: holder };
    const picked = pickRows({ ready: [readyRow({ phase, target: { workspace: "/" + phase } })], states, layouts, busy: new Set([workKey(work, states, layouts)]),
      board: { active: [{ ...work, cwd }], joined: new Set(["alpha"]) }, passedOver: (_, { kind }) => passed.push(kind), awaited: [], unanswered: [], me: "anton", slots: 5 });
    return [...picked.map((row) => row.phase), ...passed];
  };

  test("it holds nobody of its spec, except in its folder or on its files", () => {
    expect(offer("1", "7")).toEqual(["1"]);
    expect(offer("2", "7")).toEqual(["lane"]);
    expect(offer("1", "7", "/1")).toEqual(["lane"]);
  });

  test("a check runs beside it, and beside code of its spec, and nobody takes the same phase twice", () => {
    expect(offer("9", "7")).toEqual(["9"]);
    expect(offer("7", "1")).toEqual(["7"]);
    expect(offer("7", "2")).toEqual(["lane"]);
    expect(offer("7", "7", "/elsewhere")).toEqual(["lane"]);
  });

  test("its key is no PR group's, so a crew of this spec fills the lanes beside it", () => {
    expect(workKey({ spec: "alpha", phase: "7" }, states, layouts)).toBe("alpha#work/7");
    expect(pickRows({ ready: [readyRow({ phase: "1" })], states, layouts, busy: new Set(["alpha#work/7"]), awaited: [], unanswered: [], me: "anton", slots: 5 })).toHaveLength(1);
  });
});

test("the board admits only independent checkouts and publications on joined specs", () => {
  const phases = ["A", "B", "C"].map((pr, i) => phaseState({ id: String(i + 1),
    edges: { declared: true, needs: [], needsMerged: [], needsDeployed: [], pr, sameFilesAs: i === 2 ? ["1"] : [] } }));
  const state = { spec: { name: "alpha", dir: "/a" }, phases, hasProgress: true };
  const layout = specLayout(state);
  const ready = phases.map(({ id }) => readyRow({ phase: id, target: { workspace: "/" + id } }));
  const pick = (active: { spec: string; phase: string; cwd?: string }[] = [], joined = ["alpha"]) => pickRows({
    ready, states: new Map([["alpha", state]]), layouts: new Map([["alpha", layout]]), busy: new Set(active.map(w => w.spec)),
    board: { active, joined: new Set(joined) }, awaited: [], unanswered: [], me: "anton", slots: 5,
  }).map(w => w.phase);
  expect(pick()).toEqual(["1", "2"]);
  expect(pick([], [])).toEqual(["1"]);
  expect(pick([{ spec: "alpha", phase: "1" }])).toEqual([]);
  expect(pick([{ spec: "alpha", phase: "1", cwd: "/1" }])).toEqual(["2"]);
  layout.groups.get("B")!.branch = layout.groups.get("A")!.branch;
  expect(pick()).toEqual(["1"]);
  layout.groups.get("B")!.branch = "other";
  ready[1]!.target = { workspace: "/1" };
  expect(pick()).toEqual(["1"]);
  ready[1]!.target = { newWorktree: "1" };
  expect(pick()).toEqual(["1"]);
  delete ready[1]!.target;
  expect(pick()).toEqual(["1"]);
});
