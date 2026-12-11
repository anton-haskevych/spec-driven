import { expect, test } from "bun:test";
import { flightTargets } from "../board/flight-targets";
import { indexBoardClaims } from "../board/claim-index";
import type { PhaseActivity } from "../board/activity";
import { specFixture, workspaceView } from "./board-factories";
import { phaseEdges, phaseState } from "./factories";
import { runtimeBoardClaim } from "./board-runtime-factories";

const alpha = specFixture("alpha", { meta: { owner: "Anton" } });
const scope = { nodes: new Map([["alpha", alpha.node]]), workspaces: [] };
const label = () => "holder";

test("targets union activity and indexed claims in numeric order with tick, WIP and local claim precedence", () => {
  const claims = indexBoardClaims([runtimeBoardClaim("live", { phase: "10" }), runtimeBoardClaim("live", { phase: "2" }),
    runtimeBoardClaim("closed", { phase: "3" }), runtimeBoardClaim("done", { phase: "4" }), runtimeBoardClaim("gone", { phase: "5" })]);
  const activity = new Map<string, PhaseActivity>([
    ["alpha#2", { tickedIn: ["/tick", "/also"], wipIn: ["/wip"] }],
    ["alpha#3", { tickedIn: [], wipIn: ["/wip", "/other-wip"] }],
    ["alpha#1", { tickedIn: [], wipIn: ["/active"] }],
  ]);
  expect(flightTargets(activity, claims, scope, label)).toEqual([
    { spec: "alpha", phase: "1", workspace: "/active", owner: "Anton", target: { workspace: "/active" }, next: "executing" },
    { spec: "alpha", phase: "2", workspace: "/tick", alsoIn: ["/also"], holder: "holder", owner: "Anton", target: { workspace: "/tick" }, next: "ticked on branch, not merged" },
    { spec: "alpha", phase: "3", workspace: "/wip", holder: "holder", owner: "Anton", target: { workspace: "/wip" }, next: "executing" },
    { spec: "alpha", phase: "10", workspace: "/repo", holder: "holder", owner: "Anton", target: { workspace: "/repo" }, next: "executing" },
  ]);
  expect(activity.get("alpha#2")?.tickedIn).toEqual(["/tick", "/also"]);
});

test("remote-only targets have no local workspace, while local activity retains its display target", () => {
  const claims = indexBoardClaims([runtimeBoardClaim("remote"), runtimeBoardClaim("remote", { phase: "2" })]);
  const activity = new Map([["alpha#2", { tickedIn: ["/local"], wipIn: [] }]]);
  const rows = flightTargets(activity, claims, scope, label);
  expect(rows[0]).toEqual({ spec: "alpha", phase: "1", workspace: "", holder: "holder", owner: "Anton", next: "executing" });
  expect(rows[1]).toMatchObject({ workspace: "/local", target: { workspace: "/local" }, next: "ticked on branch, not merged" });
});

test("selected workspace supplies PR group, with synthetic PR fallback", () => {
  const view = workspaceView("/tick", [specFixture("alpha", { phases: [phaseState({ id: "1", edges: phaseEdges({ pr: "B" }) })] })]);
  const claims = indexBoardClaims([runtimeBoardClaim("live", { phase: "pr-C" })]);
  const rows = flightTargets(new Map([["alpha#1", { tickedIn: ["/tick"], wipIn: [] }]]), claims, { ...scope, workspaces: [view] }, label);
  expect(rows.map(({ phase, prGroup }) => [phase, prGroup])).toEqual([["1", "B"], ["pr-C", "C"]]);
});

test("base node wins over branch-only nodes; absent, finished and paused specs are omitted", () => {
  const branch = specFixture("branch");
  const paused = specFixture("paused", { status: "paused" });
  const finished = specFixture("finished", { status: "done" });
  const hidden = specFixture("alpha", { status: "paused" });
  const nodes = new Map([alpha, paused, finished].map(({ node }) => [node.spec.name, node]));
  const workspaces = [workspaceView("/branch", [branch, hidden], { branchOnly: true })];
  const activity = new Map(["missing", "paused", "finished", "branch", "alpha"].map((spec) => [spec, { tickedIn: [], wipIn: ["/branch"] }]));
  expect(flightTargets(activity, new Map(), { nodes, workspaces }, label).map(({ spec }) => spec)).toEqual(["alpha", "branch"]);
});
