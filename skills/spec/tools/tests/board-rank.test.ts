import { buildRuntimeBoard } from "../board/runtime-board";
import { boardOutput } from "../commands/board";
import { selectionWorld } from "../commands/crew/tick-ports";
import { runtimeInputs } from "./board-runtime-factories";
import { codexSource } from "./runtime-claim-factories";
import { describe, expect, test } from "bun:test";
import { buildBoard } from "../board/lanes";
import { markSafe, rankReady, unblockCounts } from "../board/rank";
import type { FlightRow } from "../board/model";
import { phaseEdges, phaseState } from "./factories";
import { boardInputs, flightRow, NOW, readyRow, specFixture, workspaceView } from "./board-factories";

const phase = (id: string, needs?: string[], overrides = {}) =>
  phaseState({ id, edges: needs ? phaseEdges({ declared: true, needs }) : phaseEdges(), ...overrides });

describe("rankReady", () => {
  test("overdue, then priority, then due, then unblocks most, then most recently updated, then name", () => {
    const rows = [
      readyRow({ spec: "by-name-b" }),
      readyRow({ spec: "by-name-a" }),
      readyRow({ spec: "recent", updated: "2026-09-30" }),
      readyRow({ spec: "unblocks", unblocks: 2 }),
      readyRow({ spec: "due", due: "2026-10-14" }),
      readyRow({ spec: "p2", priority: "p2" }),
      readyRow({ spec: "p1", priority: "p1" }),
      readyRow({ spec: "late-unranked", due: "2026-09-01", overdue: true }),
      readyRow({ spec: "late-p3", priority: "p3", due: "2026-09-02", overdue: true }),
    ];
    expect(rankReady(rows).map((row) => row.spec)).toEqual(["late-p3", "late-unranked", "p1", "p2", "due", "unblocks", "recent", "by-name-a", "by-name-b"]);
  });

  test("focus rows come before every other row, by focus position; the rest keep today's order", () => {
    const rows = [readyRow({ spec: "late-p1", priority: "p1", overdue: true }), readyRow({ spec: "focus-2", focus: 2 }), readyRow({ spec: "p2", priority: "p2" }), readyRow({ spec: "focus-1", focus: 1, priority: "p3" })];
    expect(rankReady(rows).map((row) => row.spec)).toEqual(["focus-1", "focus-2", "late-p1", "p2"]);
  });

  test("keeps readySet's order between phases of one spec", () => {
    expect(rankReady([readyRow({ phase: "4" }), readyRow({ phase: "2" })]).map((row) => row.phase)).toEqual(["4", "2"]);
  });
});

describe("unblockCounts", () => {
  test("counts the open phases that need each phase, across specs and for whole-spec refs", () => {
    const alpha = specFixture("alpha", { phases: [phase("1", []), phase("2", ["1"]), phase("3", ["1"]), phase("4", ["1"], { done: true })] });
    const beta = specFixture("beta", { phases: [phase("1", ["alpha#1", "gamma"])] });
    const gamma = specFixture("gamma", { stage: "prep" });
    const linear = specFixture("linear", { phases: [phase("1"), phase("2")] });
    const { states, nodes } = boardInputs([alpha, beta, gamma, linear]);

    expect(unblockCounts(states, nodes)).toEqual(
      new Map([
        ["alpha#1", 3],
        ["gamma", 1],
        ["linear#1", 1],
      ]),
    );
  });
});

describe("buildBoard ranking", () => {
  test("ready rows carry their unblock counts and come out ranked", () => {
    const alpha = specFixture("alpha", { meta: { priority: "p2" }, phases: [phase("1", []), phase("2", ["1"])] });
    const beta = specFixture("beta", { meta: { priority: "p1" }, stage: "create" });
    const ready = buildBoard(boardInputs([alpha, beta]), NOW).lanes.ready;

    expect(ready.map((row) => [row.spec, row.phase, row.unblocks])).toEqual([
      ["beta", undefined, 0],
      ["alpha", "1", 1],
    ]);
  });
});

describe("★ (shares no files with anything in flight)", () => {
  const ticked = (id: string, extra = {}) => phase(id, [], { done: true, ...extra });

  test("a ready row loses ★ when its spec shares code-map files with a spec in flight, related or not", () => {
    const busy = specFixture("busy", { phases: [phase("1", [])], codeMapPaths: ["src/a.ts"] });
    const near = specFixture("near", { phases: [phase("1", [])], codeMapPaths: ["src/a.ts"], relations: [{ type: "related", target: "busy" }] });
    const far = specFixture("far", { phases: [phase("1", [])], codeMapPaths: ["src/z.ts"] });
    const busyTicked = specFixture("busy", { phases: [ticked("1")] });
    const inputs = boardInputs([busy, near, far], { workspaces: [workspaceView("/wt/busy", [busyTicked])], prs: { ok: true, value: [] } });
    const ready = buildBoard(inputs, NOW).lanes.ready;

    expect(ready.map((row) => [row.spec, row.safe, row.sharesWith])).toEqual([
      ["far", true, undefined],
      ["near", false, ["busy"]],
    ]);
    const view = buildRuntimeBoard(runtimeInputs(inputs, { snapshot: { sessions: [],
      coverage: [{ source: codexSource, state: "unavailable", reason: "offline" }] } }), NOW, "Anton");
    const loaded = { ok: true, value: view } as const;
    const options = { lane: "ready", local: false, for: "me", json: false } as const;
    const text = boardOutput(loaded, options);
    expect(text).toContain("offline");
    expect(text).toMatch(/near .*shares files with busy.*src\/a.ts/);
    expect(text).toMatch(/far .*no known file overlap/);
    const { board } = JSON.parse(boardOutput(loaded, { ...options, json: true }));
    expect(board.footer.sessions).toContain("offline");
    expect(board.lanes.ready).toMatchObject([{ spec: "far", safe: false }, { spec: "near", safe: false, sharesWith: ["busy"] }]);
    expect(board.lanes.ready[1].coordination).toBeUndefined();
    expect(selectionWorld(inputs, NOW).ready).toMatchObject([{ safe: true }, { safe: false, coordination: [{ other: "busy", shared: ["src/a.ts"] }] }]);
    const [busyTree] = markSafe([readyRow({ spec: "near", safe: false, treeBusy: "occupied" })],
      view.lanes.inFlight, inputs.nodes, inputs.states);
    expect(busyTree).toMatchObject({ treeBusy: "occupied", sharesWith: ["busy"], safe: false });
    expect(busyTree?.coordination).toBeUndefined();
  });

  test("a ready row loses ★ when a same-files-as sibling is in flight", () => {
    const sibling = (id: string, sameFilesAs: string[]) => phase(id, [], { edges: phaseEdges({ declared: true, sameFilesAs }) });
    const base = specFixture("alpha", { phases: [sibling("1", []), sibling("2", ["1"]), sibling("3", [])] });
    const started = { ...sibling("2", ["1"]), summary: { deliverables: { checked: 1, unchecked: 1 }, nextRun: [] } };
    const branch = specFixture("alpha", { phases: [sibling("1", []), started, sibling("3", [])] });
    const ready = buildBoard(boardInputs([base], { workspaces: [workspaceView("/wt/a", [branch])] }), NOW).lanes.ready;

    expect(ready[0]).toMatchObject({ sharesWithPhase: "2" });
    expect(ready.map((row) => [row.phase, row.safe])).toEqual([
      ["1", false],
      ["3", true],
    ]);
  });

  test("the next phase can reuse its own completed lane before the common PR opens", () => {
    const first = phaseState({ done: true, edges: phaseEdges({ declared: true, pr: "A" }) });
    const next = phaseState({ id: "2", edges: phaseEdges({ declared: true, pr: "A", sameFilesAs: ["1"] }) });
    const spec = specFixture("alpha", { phases: [first, next] });
    spec.node.specBranch = { cutFrom: "c".repeat(40), shipAlone: [] };
    const workspace = "/wt/a";
    const inputs = boardInputs([spec], {
      workspaces: [workspaceView(workspace, [], { branch: "feat/alpha-pr-a" })],
      joinedActivity: new Map([["alpha#1", { tickedIn: [workspace], wipIn: [], built: { prGroup: "A", prNotOpened: false } }]]),
      sessions: { ok: true, value: [] }, prs: { ok: true, value: [] },
    });
    const { inFlight, ready } = buildBoard(inputs, NOW).lanes;
    expect(inFlight).toMatchObject([{ phase: "1", next: "ticked on branch, not merged" }]);
    expect(ready).toMatchObject([{ phase: "2", safe: true, target: { workspace } }]);
    const allowed = (extra: Partial<FlightRow>) => markSafe([readyRow({ phase: "2", prGroup: "A", target: { workspace } })],
      [flightRow({ phase: "1", workspace, prGroup: "A", next: "ticked on branch, not merged", ...extra })],
      inputs.nodes, inputs.states)[0]?.safe;
    expect(allowed({ session: { status: "idle", since: "earlier" } })).toBeTrue();
    for (const change of [{ holder: "other" }, { session: { status: "busy", since: "now" } },
      { session: { status: "unknown" } }, { session: { status: "remote", since: "now" } },
      { workspace: "/other" }, { alsoIn: ["/other"] }, { prGroup: "B" }, { next: "executing" }] satisfies Partial<FlightRow>[])
      expect(allowed(change)).toBeFalse();
    next.edges.sameFilesAs = [];
    first.edges.sameFilesAs = ["2"];
    expect(allowed({})).toBeTrue();
    first.pendingPush = true;
    expect(allowed({})).toBeFalse();
    first.pendingPush = false;
    first.edges.pr = "B";
    expect(allowed({})).toBeFalse();
  });
});
