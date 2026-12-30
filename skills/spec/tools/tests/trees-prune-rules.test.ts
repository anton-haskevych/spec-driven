import { describe, expect, test } from "bun:test";
import type { PhaseState, SpecState } from "../core/spec-state";
import type { PrDoc } from "../plan/docs/pr-doc";
import { specLayout } from "../pr/groups";
import { finishedWork, laneBranches, pruneCandidates, type LaneTreeFacts, type OwnTreeFacts, type TreeFacts } from "../trees/prune-rules";
import type { Workspace } from "../workspaces/list";
import { phaseEdges, phaseState } from "./factories";

const facts = (path: string, head: string, branch: string | undefined, extra: Partial<Omit<TreeFacts, "worktree">> = {}): TreeFacts => ({
  worktree: { path, head, ...(branch ? { branch } : {}), detached: !branch, locked: false, prunable: false, isMain: false } satisfies Workspace,
  inBase: false,
  placed: true,
  carriesWork: true,
  ...extra,
});
const merged = new Map([["feat/squashed", [{ number: 8, head: "s1" }]]]);

describe("pruneCandidates", () => {
  test("a clean, idle tree whose head is in base or is a merged PR's head", () => {
    const candidates = pruneCandidates([facts("/t/a", "a1", "feat/a", { inBase: true }), facts("/t/s", "s1", "feat/squashed"), facts("/t/codex", "c1", undefined, { inBase: true })], merged, "main");
    expect(candidates).toEqual([
      { head: "a1", path: "/t/a", branch: "feat/a", evidence: "in origin/main" },
      { head: "s1", path: "/t/s", branch: "feat/squashed", evidence: "#8 merged" },
      { head: "c1", path: "/t/codex", evidence: "in origin/main" },
    ]);
  });

  test("commits after the merged PR's head are unpushed work: kept", () => {
    expect(pruneCandidates([facts("/t/s", "s2", "feat/squashed")], merged, "main")).toEqual([]);
  });

  test("busy trees are kept, whatever their branch", () => {
    expect(pruneCandidates([facts("/t/b", "b1", "feat/b", { inBase: true, busy: "after x 1" })], merged, "main")).toEqual([]);
  });

  test("without PR data only base ancestry counts", () => {
    expect(pruneCandidates([facts("/t/s", "s1", "feat/squashed")], undefined, "main")).toEqual([]);
  });

  test("a folder outside the tree root is another tool's (an Orca chat, a Codex task): kept, merged or not", () => {
    const outside = { placed: false };
    expect(pruneCandidates([facts("/orca/scup", "m1", "me/scup", { ...outside, inBase: true }), facts("/codex/t", "c1", undefined, { ...outside, inBase: true }), facts("/orca/s", "s1", "feat/squashed", outside)], merged, "main")).toEqual([]);
  });

  test("a branch in base that never held work of its own is fresh, not merged: kept", () => {
    expect(pruneCandidates([facts("/t/fresh", "m1", "feat/fresh", { inBase: true, carriesWork: false })], merged, "main")).toEqual([]);
  });
});

describe("pruneCandidates, lane trees of spec-branch mode", () => {
  const lane = (extra: Partial<LaneTreeFacts> = {}): LaneTreeFacts => ({ spec: "x", specBranch: "feat/x", published: true, laneOpen: false, ...extra });
  const tree = (extra: Partial<LaneTreeFacts> = {}) => facts("/t/x-pr-b", "h1", "feat/x-pr-b", { lane: lane(extra) });

  test("a completed lane whose local tip reached the integration branch can be removed", () => {
    expect(pruneCandidates([tree()], new Map(), "main")).toEqual([{ head: "h1", path: "/t/x-pr-b", branch: "feat/x-pr-b", evidence: "lane in origin/feat/x" }]);
  });

  test("kept while its lane has an open phase, isn't in feat/<spec>, or the tree holds code beyond it", () => {
    expect(pruneCandidates([tree({ laneOpen: true }), tree({ published: false })], new Map(), "main")).toEqual([]);
  });

  test("a merged PR or base ancestry cannot retire a lane with unfinished work", () => {
    const open = tree({ laneOpen: true, mergedPr: 31 });
    expect(pruneCandidates([open, { ...open, inBase: true }], new Map(), "main")).toEqual([]);
    expect(pruneCandidates([tree({ specBranch: undefined, mergedPr: 31 })], new Map(), "main")).toEqual([{ head: "h1", path: "/t/x-pr-b", branch: "feat/x-pr-b", evidence: "#31 merged" }]);
    expect(pruneCandidates([tree({ mergedPr: 31, published: false })], new Map(), "main")).toEqual([]);
  });

  test("a busy lane tree is kept", () => {
    expect(pruneCandidates([{ ...tree(), busy: "after x 4" }], new Map(), "main")).toEqual([]);
  });
});

test("a finished setup or check folder goes once its tip is on origin and its documents are on main", () => {
  const own = (extra: Partial<OwnTreeFacts> = {}, around: Partial<TreeFacts> = {}) => pruneCandidates([facts("/t/x-work-7", "h1", "work/x/7", { own: { isOnOrigin: true, hasUnpublishedDocs: false, ...extra }, ...around })], new Map(), "main");
  expect(own()).toEqual([{ head: "h1", path: "/t/x-work-7", branch: "work/x/7", evidence: "finished, its documents in origin/main" }]);
  // Nothing was ever committed there.
  expect(own({}, { inBase: true, carriesWork: false })).toHaveLength(1);
  expect([own({ isOnOrigin: false }), own({ hasUnpublishedDocs: true }), own({}, { busy: "after x 7" }), own({}, { placed: false })]).toEqual([[], [], [], []]);
});

describe("laneBranches", () => {
  const phase = (id: string, pr: string, done = false): PhaseState => phaseState({ id, done, edges: phaseEdges({ declared: true, pr }) });
  const state = (phases: PhaseState[]): SpecState => ({ spec: { name: "x", dir: "/specs/x" }, hasProgress: true, phases });
  const doc = (group: string, extra: Partial<PrDoc> = {}): PrDoc => ({ group, branch: `feat/x-pr-${group.toLowerCase()}`, state: "not-opened", ...extra });
  const phases = [phase("1", "A", true), phase("2", "B"), phase("3", "S", true)];

  test("in the mode: each lane by branch with its spec branch and whether a phase is open; ship-alone groups are no lanes", () => {
    const layouts = new Map([["x", specLayout(state(phases), { cutFrom: "c0ffee1", shipAlone: ["S"] })]]);
    expect(laneBranches(layouts, () => [doc("A"), doc("B")])).toEqual(
      new Map([
        ["feat/x-pr-a", { spec: "x", specBranch: "feat/x", laneOpen: false }],
        ["feat/x-pr-b", { spec: "x", specBranch: "feat/x", laneOpen: true }],
      ]),
    );
  });

  test("out of the mode: only groups whose document reads merged, with its number", () => {
    const layouts = new Map([["x", specLayout(state(phases))]]);
    expect(laneBranches(layouts, () => [doc("A", { state: "merged", number: 31 }), doc("B")])).toEqual(new Map([["feat/x-pr-a", { spec: "x", laneOpen: false, mergedPr: 31 }]]));
  });
});

test("a branch is finished with its published group, a shared one only once its PR is merged", () => {
  const phase = (id: string, pr: string, done: boolean): PhaseState => phaseState({ id, done, edges: phaseEdges({ declared: true, pr }) });
  const layoutOf = (phases: PhaseState[], cutFrom?: string) => specLayout({ spec: { name: "x", dir: "/specs/x" }, hasProgress: true, phases }, cutFrom === undefined ? undefined : { cutFrom, shipAlone: [], isolated: true });
  const earlier = "crew/x-" + "a".repeat(12), current = "crew/x-" + "b".repeat(12), cut = "b".repeat(40);
  const doc = (state: PrDoc["state"]): PrDoc[] => [{ group: "default", branch: current, state, number: 9 }];
  const open = finishedWork(new Map([["x", layoutOf([phase("1", "A", true), phase("2", "B", false)], cut)]]), () => doc("merged"));
  expect(open("feat/x-pr-a")).toEqual({ isKnown: true, spec: "x" });
  // The lane still open merges back there, whatever was merged before.
  expect([open("feat/x-pr-b"), open(current)]).toEqual([{ isKnown: true }, { isKnown: true }]);
  expect(open(earlier)).toEqual({ isKnown: true, spec: "x" });
  expect([open("feat/x-pr-c"), open("me/notes"), open("crew/y-" + "a".repeat(12))]).toEqual([{ isKnown: false }, { isKnown: false }, { isKnown: false }]);
  const done = new Map([["x", layoutOf([phase("1", "A", true)], cut)]]);
  expect([finishedWork(done, () => doc("open"))(current), finishedWork(done, () => doc("merged"))(current)]).toEqual([{ isKnown: true }, { isKnown: true, spec: "x" }]);
});

test.each([["one shared branch", { cutFrom: "c0ffee1", shipAlone: [] }], ["none", undefined]])("a setup or check branch is finished with its phase alone, with %s", (_, specBranch) => {
  const apart = (id: string, extra: Partial<PhaseState>): PhaseState => phaseState({ id, code: false, work: "check", ...extra });
  const phases = [phaseState({ id: "1", edges: phaseEdges({ declared: true, pr: "A" }) }), apart("7", { done: true }), apart("8", {}), apart("9.10", { done: true, pendingPush: true })];
  const isFinished = finishedWork(new Map([["x", specLayout({ spec: { name: "x", dir: "/specs/x" }, hasProgress: true, phases }, specBranch)]]), () => undefined);
  expect(["7", "8", "9.10", "10"].map((id) => isFinished("work/x/" + id))).toEqual([{ isKnown: true, spec: "x" }, { isKnown: true }, { isKnown: true }, { isKnown: false }]);
});
