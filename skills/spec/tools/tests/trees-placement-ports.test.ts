import { describe, expect, test } from "bun:test";
import { rowKey } from "../core/row-key";
import { specLayout, type SpecLayout } from "../pr/groups";
import { placeTree, type Occupants, type PlacementDeps, type PlaceWorld } from "../trees/place";
import type { Freshness } from "../trees/freshness";
import { notMerged } from "./not-merged";
import type { Pin } from "../publish/snapshot";
import { heldClaim, phaseEdges, phaseState, liveSession } from "./factories";

const world: PlaceWorld = {
  occupants: () => { throw new Error("nothing was fetched"); },
  defaultBranch: "main", ownSessionId: "me",
  worktrees: [{ path: "/never-read", branch: "feat/one-pr-a", head: "abc", detached: false, locked: false, prunable: false, isMain: false }],
  claims: [], sessions: { ok: true, value: [liveSession({ sessionId: "other", cwd: "/never-read", status: "idle" })] },
  activity: new Map(),
  views: [{ spec: { name: "one", dir: "/missing" }, hasProgress: true, phases: [phaseState({ edges: phaseEdges({ pr: "A" }) })] }],
};

// A new tree, or one that is busy, never looks at its published branch.
const unasked: Omit<PlacementDeps, "loadWorld" | "addTree" | "hasUncommittedChanges"> = {
  ...notMerged,
  keepFolder: () => { throw new Error("must not keep"); },
  fetchPublished: async () => { throw new Error("must not fetch"); },
  bringForward: () => { throw new Error("must not move"); },
  // Code never asks.
  followBase: () => { throw new Error("must not follow a base"); },
};

test("placement awaits one world and uses only the injected dirty check", async () => {
  let reads = 0;
  const dirty: string[] = [];
  const deps: PlacementDeps = {
    ...unasked,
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
    ...unasked,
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
    ...unasked,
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
    ...unasked,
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

test("a code phase with no pr: beside setup work keeps the spec's branch, cut from the default branch", async () => {
  const state = { spec: { name: "one", dir: "/missing" }, hasProgress: true, phases: [
    phaseState({ id: "1", edges: phaseEdges({ pr: "A" }) }), phaseState({ id: "2" }), phaseState({ id: "3", code: false, work: "setup" }),
  ] };
  const cut: string[] = [];
  const placedIn = async (layout?: SpecLayout) => placeTree({ spec: "one", phase: "2" }, {
    ...unasked,
    loadWorld: async () => ({ ok: true, value: { ...world, worktrees: [], views: [state], ...(layout && { layout }) } }),
    addTree: async (name, base) => {
      cut.push(`${name.branch} in ${name.folder} from ${base}`);
      return { ok: false, reason: "fixture" };
    },
    hasUncommittedChanges: () => false,
  });
  await placedIn();
  await placedIn(specLayout(state));
  await placedIn(specLayout(state, { cutFrom: "abc", shipAlone: [] }));
  await placedIn(specLayout(state, { cutFrom: "a".repeat(40), shipAlone: [], isolated: true }));
  expect(new Set(cut)).toEqual(new Set(["feat/one in one from main"]));
});

test("the final PR's babysitter gets a tree on feat/<spec>, cut or taken over even when asked for an existing one", async () => {
  const state = { spec: { name: "one", dir: "/missing" }, hasProgress: true, phases: [phaseState({ id: "1", edges: phaseEdges({ pr: "A" }) }), phaseState({ id: "2", edges: phaseEdges({ pr: "D" }) })] };
  const layout = specLayout(state, { cutFrom: "abc", shipAlone: ["D"] });
  const cut: string[] = [];
  const deps: PlacementDeps = {
    ...unasked,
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
    ...unasked,
    loadWorld: async () => ({ ok: true, value: { ...world, sessions: { ok: true, value: [] }, worktrees: [onSpecBranch], views: [state], layout, occupants: () => world } }),
    fetchPublished: async (branch) => ({ ok: true, value: "tip of " + branch }),
    bringForward: (folder, published) => {
      expect([folder, published]).toEqual([{ path: "/trees/one", branch: "feat/one" }, { ok: true, value: "tip of feat/one" }]);
      return { kind: "current" };
    },
    addTree: async () => { throw new Error("must not add"); },
    hasUncommittedChanges: () => false,
    keepFolder: () => undefined,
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
    ...unasked,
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

describe("an existing folder never moves under somebody's work", () => {
  const path = "/never-read";
  const alone = { sessions: { ok: true as const, value: [] }, claims: [] };
  const claimOf = (sessionId: string) => ({ ...alone, claims: [heldClaim("live", { spec: "one", phase: "2", sessionId, workspace: path })] });
  // What placement decides after the fetch: a busy answer, or what keeps the folder where it is.
  async function placed({ after = alone, dirty = false, removed, ...more }: { after?: Occupants; dirty?: boolean; removed?: string; assigned?: string } & Partial<Pick<PlaceWorld, "startingWorker">>) {
    const { startingWorker, assigned } = more;
    const result = await placeTree({ spec: "one", phase: "1", ...(assigned && { assigned }) }, {
      ...notMerged,
      loadWorld: async () => ({ ok: true, value: { ...world, ...alone, occupants: () => after, ...(startingWorker && { startingWorker }) } }),
      addTree: async () => { throw new Error("must not add"); },
      hasUncommittedChanges: () => dirty,
      keepFolder: () => removed,
      fetchPublished: async () => ({ ok: true, value: "newer" }),
      followBase: unasked.followBase,
      bringForward: (_folder, _published, stay) => ({ kind: "unknown", why: stay()?.why ?? "moved" }),
    });
    if (!result.ok || result.value.kind === "added") throw new Error("not placed");
    return result.value.kind === "busy" ? "busy: " + result.value.holder : result.value.freshness;
  }

  test("a free, clean folder moves", async () => {
    expect(await placed({})).toEqual({ kind: "unknown", why: "moved" });
  });

  test("a folder that is being removed is given to nobody", async () => {
    expect(await placed({ removed: "it is being removed" })).toBe("busy: it is being removed");
  });

  test("a claim that appears during the fetch makes it busy", async () => {
    expect(await placed({ after: claimOf("other") })).toBe("busy: after one 2 (session other)");
  });

  test.each([
    ["this session already works there", { after: claimOf("me") }, "you already work here"],
    ["the caller is an assigned worker", { assigned: path }, "you already work here"],
    ["a crew worker was only just sent", { startingWorker: () => "a crew worker was sent here" }, "a crew worker was sent here"],
    ["sessions can't be read", { after: { ...alone, sessions: { ok: false as const, reason: "unreadable" } } }, "nobody can tell who works here"],
    ["edits are unsaved", { dirty: true }, "it has unsaved edits"],
  ])("it stays when %s", async (_name, facts, why) => {
    expect(await placed(facts)).toEqual({ kind: "unknown", why });
  });
});

describe("a branch whose PR is merged", () => {
  const path = "/never-read", branch = "feat/one-pr-a", main: Pin = { ok: true, value: "main" };
  const none = { sessions: { ok: true as const, value: [] }, claims: [] };
  const claimOf = (sessionId: string) => ({ ...none, claims: [heldClaim("live", { spec: "one", phase: "1", sessionId, workspace: path })] });
  const plan = (pr?: string) => ({ spec: { name: "one", dir: "/missing" }, hasProgress: true, phases: [phaseState({ edges: phaseEdges({ ...(pr && { pr }) }) }), phaseState({ id: "2", edges: phaseEdges({ pr: "D" }) })] });
  interface Facts extends Partial<PlaceWorld> {
    request?: Partial<Parameters<typeof placeTree>[0]>;
    after?: Occupants;
    dirty?: boolean;
    // What the merged PR says, what origin has of main and of the branch, and what main has.
    missing?: { number: number; merge?: string; head?: string };
    mainTip?: Pin;
    published?: Freshness;
    onMain?: string[];
    added?: { how: "created" | "reused-branch" | "took-over"; freshness?: Freshness };
  }
  // The real decisions. Only Git is played: a branch that moved there has the merge, and so has one that origin restarted.
  async function placed({ request, after = none, dirty = false, missing = { number: 7, merge: "merge", head: "shipped" }, mainTip = main, published = { kind: "current" }, onMain = ["merge"], added, ...facts }: Facts = {}) {
    let lacks = true, stayed: string | undefined;
    const did: string[] = [];
    const deps: PlacementDeps = {
      loadWorld: async () => ({ ok: true, value: { ...world, ...none, occupants: () => after, ...facts, ...(added && { worktrees: [] }) } }),
      addTree: async (name) => ({ ok: true, value: { kind: "added", branch: name.branch, path, setup: { copied: [] }, ...added! } }),
      hasUncommittedChanges: () => dirty,
      keepFolder: () => undefined,
      fetchPublished: async (name) => { did.push(`fetch ${name}`); return name === "main" ? mainTip : { ok: true, value: "tip" }; },
      followBase: () => { did.push("follow"); return { kind: "current" }; },
      bringForward: (_folder, _published, stay) => {
        stayed = stay()?.why;
        if (published.kind === "moved") lacks = false;
        return published;
      },
      missingMerge: () => lacks ? missing : undefined,
      contains: (_tip, commit) => onMain.includes(commit),
      fetchShipped: ({ head }) => head !== "gone",
      moveToRestart: () => { did.push("restart"); lacks = false; return { kind: "restarted", pull: 7, main: "main", later: 0 }; },
    };
    const place = async () => {
      const result = await placeTree({ spec: "one", phase: "1", ...request }, deps);
      if (!result.ok) throw new Error(result.reason);
      if (result.value.kind === "busy") return "busy";
      const { freshness } = result.value;
      return freshness?.kind === "merge-missing" ? `${freshness.why}. ${freshness.next}` : freshness?.kind;
    };
    return { said: await place(), did, place, stayed };
  }
  const restarted = { said: "restarted", did: expect.arrayContaining(["restart"]) };

  test("starts again, and placing it twice does it once", async () => {
    const { said, did, place } = await placed();
    expect([said, did]).toEqual(["restarted", [`fetch ${branch}`, "fetch main", "restart"]]);
    expect([await place(), did.filter((each) => each === "restart")]).toEqual([undefined, ["restart"]]);
  });

  test.each([
    ["the session that holds its phase", { after: claimOf("me") }],
    ["a crew's worker that has claimed", { request: { assigned: path, hasClaimed: true }, after: claimOf("me"), startingWorker: () => "a crew worker was sent here" }],
    ["work without a group", { views: [plan()], worktrees: [{ ...world.worktrees[0]!, branch: "feat/one" }] }],
    ["a group that ships alone while the crew is between two branches", { deliveryGap: () => ({ spec: "one", number: 7, branch: "feat/one", groups: new Set(["B"]), phases: new Set(["3"]), verifiedLayout: true }) }],
  ] satisfies [string, Facts][])("starts again for %s", async (_name, facts) => {
    expect(await placed(facts)).toMatchObject({ ...restarted, stayed: undefined });
  });

  test.each(["created", "reused-branch", "took-over"] as const)("starts again in a new folder (%s)", async (how) => {
    expect(await placed({ added: { how } })).toMatchObject(restarted);
    const lacking = { kind: "behind", commits: 1, why: "it also has 1 commit of its own", merge: true } as const;
    expect(await placed({ added: { how }, published: lacking }), "origin has commits that the folder lacks").toMatchObject({ said: "behind", did: expect.not.arrayContaining(["restart"]) });
  });

  test.each([
    ["a worker hasn't claimed yet", { request: { assigned: path } }, /^you already work here\. Claim the phase and place it again\./],
    ["a worker was only just sent there", { startingWorker: () => "a crew worker was sent here" }, /^a crew worker was sent here/],
    ["it has unsaved edits", { dirty: true, after: claimOf("me") }, /^this folder has unsaved edits\. Claim the phase, look at them, commit/],
    ["main can't be read", { mainTip: { ok: false, reason: "offline" } as Pin }, /^origin\/main could not be read \(offline\)\. .*place the phase again in a few minutes/],
    ["main lacks the merge", { onMain: [] }, /^origin\/main doesn't have that merge\. .*place the phase again/],
    ["nobody here knows the merge", { missing: { number: 7 } }, /hasn't heard yet which commits it has/],
    ["what it shipped is gone", { missing: { number: 7, merge: "merge", head: "gone" } }, /could not be read from origin/],
    ["somebody arrives during the fetch", { after: claimOf("other") }, /^busy$/],
    ["the folder can't take its own newer commits", { published: { kind: "behind", commits: 1, why: "files are in the way" } as const }, /^behind$/],
    ["origin has the restart already", { published: { kind: "moved", commits: 3 } as const }, /^moved$/],
  ] satisfies [string, Facts, RegExp][])("doesn't start again when %s", async (_name, facts, says) => {
    const { said, did } = await placed(facts);
    expect(said).toMatch(says);
    expect(did).not.toContain("restart");
  });

  const inMode = (pr?: string) => ({ views: [plan(pr)], layout: specLayout(plan(pr), { cutFrom: "abc", shipAlone: ["D"] }) });
  const gap = { spec: "one", number: 7, branch: "feat/one", groups: new Set(["A"]), phases: new Set(["1"]), verifiedLayout: true };
  test.each([
    ["a lane", inMode("A")],
    ["the shared branch", { ...inMode(), worktrees: [{ ...world.worktrees[0]!, branch: "feat/one" }] }],
    ["a lane before the crew goes on", { deliveryGap: () => gap }],
    ["the merged shared branch before the crew goes on", { views: [plan()], worktrees: [{ ...world.worktrees[0]!, branch: "feat/one" }], deliveryGap: () => gap }],
    ["a folder on another branch, where work was ticked", { worktrees: [{ ...world.worktrees[0]!, branch: "feat/other" }], activity: new Map([[rowKey({ spec: "one", phase: "1" }), { tickedIn: [path], wipIn: [] }]]) }],
    ["a babysitter's folder", { request: { phase: "pr-A", existingOnly: true } }],
  ] satisfies [string, Facts][])("never starts again: %s", async (_name, facts) => {
    const { said, did, stayed } = await placed({ ...facts, after: claimOf("me") });
    expect([said, did.length, stayed], "and it stays still under whoever holds it").toEqual([undefined, 1, "you already work here"]);
  });
});
