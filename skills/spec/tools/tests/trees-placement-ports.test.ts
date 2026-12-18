import { expect, test } from "bun:test";
import { rowKey } from "../board/phase-keys";
import { specLayout } from "../pr/groups";
import { placeTree, type PlacementDeps, type PlaceWorld } from "../trees/place";
import { phaseEdges, phaseState, liveSession } from "./factories";

const world: PlaceWorld = {
  defaultBranch: "main", ownSessionId: "me",
  worktrees: [{ path: "/never-read", branch: "feat/one-pr-a", head: "abc", detached: false, locked: false, prunable: false, isMain: false }],
  claims: [], sessions: { ok: true, value: [liveSession({ sessionId: "other", cwd: "/never-read", status: "idle" })] },
  activity: new Map(),
  views: [{ spec: { name: "one", dir: "/missing" }, hasProgress: true, phases: [phaseState({ edges: phaseEdges({ pr: "A" }) })] }],
};

test("placement awaits one world and uses only the injected dirty check", async () => {
  let reads = 0;
  const dirty: string[] = [];
  const deps: PlacementDeps = {
    async loadWorld(spec) { expect(spec).toBe("one"); reads++; return { ok: true, value: world }; },
    addTree: async () => { throw new Error("existing tree must not be added"); },
    hasUncommittedChanges(path) { dirty.push(path); return true; },
  };
  expect(await placeTree({ spec: "one", phase: "1" }, deps)).toEqual({ ok: true, value: {
    kind: "busy", branch: "feat/one-pr-a", path: "/never-read", holder: "session other left uncommitted changes there",
  } });
  expect(reads).toBe(1);
  expect(dirty).toEqual(["/never-read"]);
});

test("world failure and existing-only requests never add a tree", async () => {
  const deps: PlacementDeps = {
    loadWorld: async () => ({ ok: false, reason: "cannot read placement inputs" }),
    addTree: async () => { throw new Error("must not add"); },
    hasUncommittedChanges: () => { throw new Error("must not inspect dirt"); },
  };
  expect(await placeTree({ spec: "one", phase: "1" }, deps)).toEqual({ ok: false, reason: "cannot read placement inputs" });
  deps.loadWorld = async () => ({ ok: true, value: { ...world, worktrees: [] } });
  expect(await placeTree({ spec: "one", phase: "1", assigned: "/assigned" }, deps)).toMatchObject({ ok: false });
  for (const phase of ["1", "pr-A"]) {
    expect(await placeTree({ spec: "one", phase, existingOnly: true }, deps)).toEqual({ ok: false, reason: "no tree for feat/one-pr-a" });
  }
  expect(await placeTree({ spec: "one", phase: "pr-Z", existingOnly: true }, deps)).toEqual({ ok: false, reason: "PR group Z is not in one" });
});

test("ownership refusal precedes the add port and permitted addition receives the loaded world", async () => {
  let additions = 0;
  const absent = { ...world, owner: "taras", worktrees: [] };
  const deps: PlacementDeps = {
    loadWorld: async () => ({ ok: true, value: absent }),
    addTree: async (name, base, loaded) => {
      expect(loaded).toBe(absent);
      expect(name.branch).toBe("feat/one-pr-a");
      expect(base).toBe("main");
      additions++;
      return { ok: false, reason: "fixture addition result" };
    },
    hasUncommittedChanges: () => false,
  };
  expect(await placeTree({ spec: "one", phase: "1", onlyFor: "anton" }, deps)).toEqual({ ok: false, reason: "one is taras's; this crew is anton's. Open it in your own session instead" });
  expect(additions).toBe(0);
  expect(await placeTree({ spec: "one", phase: "1" }, deps)).toEqual({ ok: false, reason: "fixture addition result" });
  expect(additions).toBe(1);
});

test("in spec-branch mode a lane's new tree is cut from feat/<spec>, a ship-alone group's from the default branch", async () => {
  const state = { spec: { name: "one", dir: "/missing" }, hasProgress: true, phases: [phaseState({ id: "1", edges: phaseEdges({ pr: "A" }) }), phaseState({ id: "2", edges: phaseEdges({ pr: "D" }) })] };
  const layout = specLayout(state, { cutFrom: "abc", shipAlone: ["D"] });
  const cut: string[] = [];
  const deps: PlacementDeps = {
    loadWorld: async () => ({ ok: true, value: { ...world, worktrees: [], views: [state], layout } }),
    addTree: async (name, base) => {
      cut.push(`${name.branch} from ${base}`);
      return { ok: false, reason: "fixture" };
    },
    hasUncommittedChanges: () => false,
  };
  await placeTree({ spec: "one", phase: "1" }, deps);
  await placeTree({ spec: "one", phase: "2" }, deps);
  expect(cut).toEqual(["feat/one-pr-a from feat/one", "feat/one-pr-d from main"]);
});

test("the final PR's babysitter gets a tree on feat/<spec>, cut or taken over even when asked for an existing one", async () => {
  const state = { spec: { name: "one", dir: "/missing" }, hasProgress: true, phases: [phaseState({ id: "1", edges: phaseEdges({ pr: "A" }) }), phaseState({ id: "2", edges: phaseEdges({ pr: "D" }) })] };
  const layout = specLayout(state, { cutFrom: "abc", shipAlone: ["D"] });
  const cut: string[] = [];
  const deps: PlacementDeps = {
    loadWorld: async () => ({ ok: true, value: { ...world, worktrees: [], views: [state], layout } }),
    addTree: async (name, base) => {
      cut.push(`${name.branch} in ${name.folder} from ${base}`);
      return { ok: false, reason: "fixture" };
    },
    hasUncommittedChanges: () => false,
  };
  await placeTree({ spec: "one", phase: "pr-default", existingOnly: true }, deps);
  expect(cut).toEqual(["feat/one in one from feat/one"]);
  expect(await placeTree({ spec: "one", phase: "pr-D", existingOnly: true }, deps)).toEqual({ ok: false, reason: "no tree for feat/one-pr-d" });
});

test("pr-default finds the tree already on feat/<spec>", async () => {
  const state = { spec: { name: "one", dir: "/missing" }, hasProgress: true, phases: [phaseState({ id: "1", edges: phaseEdges({ pr: "A" }) })] };
  const layout = specLayout(state, { cutFrom: "abc", shipAlone: [] });
  const onSpecBranch = { ...world.worktrees[0]!, path: "/trees/one", branch: "feat/one" };
  const deps: PlacementDeps = {
    loadWorld: async () => ({ ok: true, value: { ...world, sessions: { ok: true, value: [] }, worktrees: [onSpecBranch], views: [state], layout } }),
    addTree: async () => { throw new Error("must not add"); },
    hasUncommittedChanges: () => false,
  };
  expect(await placeTree({ spec: "one", phase: "pr-default", existingOnly: true }, deps)).toEqual({ ok: true, value: { kind: "found", branch: "feat/one", path: "/trees/one" } });
});

test("pr-default never takes a lane's tree, even when every lane phase was ticked there", async () => {
  const state = { spec: { name: "one", dir: "/missing" }, hasProgress: true, phases: [phaseState({ id: "1", edges: phaseEdges({ pr: "A" }) })] };
  const layout = specLayout(state, { cutFrom: "abc", shipAlone: [] });
  const lane = { ...world.worktrees[0]!, path: "/trees/one-pr-a", branch: "feat/one-pr-a" };
  const activity = new Map([[rowKey({ spec: "one", phase: "1" }), { tickedIn: ["/trees/one-pr-a"], wipIn: [] }]]);
  const cut: string[] = [];
  const deps: PlacementDeps = {
    loadWorld: async () => ({ ok: true, value: { ...world, sessions: { ok: true, value: [] }, worktrees: [lane], activity, views: [state], layout } }),
    addTree: async (name, base) => {
      cut.push(`${name.branch} in ${name.folder} from ${base}`);
      return { ok: false, reason: "fixture" };
    },
    hasUncommittedChanges: () => false,
  };
  await placeTree({ spec: "one", phase: "pr-default", existingOnly: true }, deps);
  expect(cut).toEqual(["feat/one in one from feat/one"]);
});
