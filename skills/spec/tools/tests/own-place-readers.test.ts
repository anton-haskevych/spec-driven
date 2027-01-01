import { expect, test } from "bun:test";
import type { PhaseActivity } from "../board/activity";
import { treeTarget } from "../board/tree-target";
import { takeRefusal } from "../claims/rules";
import { rowKey } from "../core/row-key";
import { workspaceProblem } from "../crew/workspace-overlap";
import type { PhaseState } from "../core/spec-state";
import { specLayout } from "../pr/groups";
import { placeTree, type PlaceWorld } from "../trees/place";
import type { Workspace } from "../workspaces/list";
import { boardInputs, specFixture, workspaceView } from "./board-factories";
import { heldClaim, phaseEdges, phaseState } from "./factories";
import { notMerged } from "./not-merged";

const OLD = "/trees/x", CHECK = "/trees/x-work-9";
const phases = [phaseState({ id: "1" }), phaseState({ id: "7", code: false, work: "setup" }), phaseState({ id: "9", code: false, work: "check", edges: phaseEdges({ needs: ["1"] }) })];
// Phase 7 was begun in the spec's folder: it was held there, and one of its tasks was done there.
const activity = new Map<string, PhaseActivity>([[rowKey({ spec: "x", phase: "7" }), { tickedIn: [], wipIn: [OLD] }]]);
const claims = [heldClaim("closed", { spec: "x", phase: "7", sessionId: "earlier", workspace: OLD })];
const folders = [{ path: OLD, branch: "feat/x" }, { path: CHECK, branch: "work/x/9" }];

const folderAt = (path: string, branch: string): Workspace => ({ path, branch, head: "abc", detached: false, locked: false, prunable: false, isMain: false });

async function placedBy(views: PhaseState[][], phase: string): Promise<string> {
  const states = views.map((phases) => ({ spec: { name: "x", dir: "/specs/x" }, hasProgress: true, phases }));
  const world: PlaceWorld = {
    defaultBranch: "main", sessions: { ok: true, value: [] }, claims, activity, views: states, layout: specLayout(states[0]!),
    worktrees: folders.map(({ path, branch }) => folderAt(path, branch)),
    occupants: () => ({ sessions: { ok: true, value: [] }, claims }),
  };
  const placed = await placeTree({ spec: "x", phase }, {
    ...notMerged,
    loadWorld: async () => ({ ok: true, value: world }),
    addTree: async (name) => ({ ok: false, reason: "new " + name.folder }),
    hasUncommittedChanges: () => false, keepFolder: () => undefined,
    fetchPublished: async () => ({ ok: true, value: "tip" }), bringForward: () => ({ kind: "current" }), followBase: () => ({ kind: "current" }),
  });
  return placed.ok ? placed.value.path : placed.reason;
}

function onTheBoard(phase: string): string {
  const spec = specFixture("x", { phases });
  const { target } = treeTarget(spec.state, phase, boardInputs([spec], { claims, workspaces: folders.map(({ path, branch }) => workspaceView(path, [], { branch })) }), activity);
  return "workspace" in target ? target.workspace : "new " + target.newWorktree;
}

test.each([["7", "new x-work-7"], ["9", CHECK], ["1", OLD]])("the board and trees place send phase %s to %s", async (phase, where) => {
  expect(onTheBoard(phase)).toBe(where);
  expect(await placedBy([phases], phase)).toBe(where);
});

test("a folder nobody can read holds back its phases and what shares their files, no setup or check beside it", () => {
  const spec = specFixture("x", { phases: [...phases, phaseState({ id: "2", edges: phaseEdges({ sameFilesAs: ["9"] }) })] }), other = specFixture("y", { phases: [phaseState({ id: "1" })] });
  const plans = { ...boardInputs([spec]).plans, isJoined: () => true };
  const heldBy = (path: string, branch: string, holder: string) => {
    const incomplete = [{ workspace: folderAt(path, branch), kind: "timeout" as const, reason: "timed out", specs: ["x"] }];
    const inputs = boardInputs([spec, other], { incomplete, claims: [heldClaim("live", { spec: "x", phase: holder, workspace: path })] });
    const world = { ...inputs, plans, layouts: new Map([["x", specLayout(spec.state)]]) };
    return ["x 1", "x 2", "x 7", "x 9", "y 1"].filter((work) => workspaceProblem(world, { spec: work[0]!, phase: work.slice(2) }) !== undefined);
  };
  expect(heldBy(CHECK, "work/x/9", "9")).toEqual(["x 2", "x 9"]);
  expect(heldBy(OLD, "feat/x", "1")).toEqual(["x 1", "x 2", "x 9"]);
  // Begun there, and still held there.
  expect(heldBy(OLD, "feat/x", "7")).toContain("x 7");
});

test("a setup phase that only this checkout has gets its own folder too", async () => {
  expect(await placedBy([phases.slice(0, 1), phases], "7")).toBe("new x-work-7");
});

test("its own folder may take a phase that was begun elsewhere, and no other folder may", () => {
  const state = { spec: { name: "x", dir: "/specs/x" }, hasProgress: true, phases };
  const refusal = (currentPath: string, currentBranch: string) => takeRefusal("x", "7", { baseState: state, layout: specLayout(state), activity, currentPath, currentBranch });
  expect(refusal("/trees/x-work-7", "work/x/7")).toBeUndefined();
  expect(refusal(CHECK, "work/x/9")).toBe("phase 7 is in progress in " + OLD);
});
