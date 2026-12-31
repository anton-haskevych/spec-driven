import { describe, expect, test } from "bun:test";
import type { BranchPush } from "../plan/docs/branch-push";
import { branchChanges, type BranchHistory } from "../crew/rules/branch-changes";
import { releaseContents, type ReleaseFacts, type ReleasePhase } from "../crew/rules/release-contents";

const line = (...ids: string[]) => new Set(ids);

// c0 ─ a1 ─ a2 ─ a3 in lane A. Each commit edits a file of its own name.
function history(overrides: Partial<BranchHistory> = {}): BranchHistory {
  const commits = ["a3", "a2", "a1"].map((id, at, all) => ({ id, parents: [all[at + 1] ?? "c0"], paths: [id] }));
  return {
    head: "a3", cutFrom: "c0", commits, differs: new Set(["a1", "a2", "a3"]), pushes: [], attributed: [], ticks: [],
    lanes: [{ lane: "A", phases: [{ id: "1", done: true }, { id: "3", done: false }], line: line("a1", "a2", "a3") }],
    ...overrides,
  };
}
const push = (from: string, to: string, by: BranchPush["by"]): BranchPush => ({ from, to, by });
const owners = (given: BranchHistory) => Object.fromEntries(branchChanges(given).map(({ commit, owner }) => [commit, owner]));
const unclear = (lane?: string) => expect.objectContaining({ unclear: expect.any(String), ...(lane && { lane }) });

describe("whose a change is", () => {
  test("a push names its phase, a recorded task commit wins over it, and the PR's worker belongs to no phase", () => {
    const found = owners(history({
      pushes: [push("c0", "a2", { lane: "A", phase: "1" }), push("a2", "a3", "sitter")],
      ticks: [{ phase: "3", commit: "a2" }],
    }));
    expect(found).toEqual({ a1: { phase: "1" }, a2: { phase: "3" }, a3: "sitter" });
  });

  test("a gap stays open after a later push, and an entry whose push never landed is ignored", () => {
    const found = owners(history({ pushes: [push("c0", "a1", { lane: "A", phase: "1" }), push("a2", "a3", { lane: "A", phase: "1" }), push("a1", "never-landed", { lane: "A", phase: "1" })] }));
    expect(found).toEqual({ a1: { phase: "1" }, a2: unclear("A"), a3: { phase: "1" } });
  });

  test("what the overseer settled closes a gap, for a phase or for the PR's worker", () => {
    const attributed = [{ commit: "a1", by: "sitter" as const }, { commit: "a2", by: { phase: "1" } }];
    expect(owners(history({ attributed }))).toEqual({ a1: "sitter", a2: { phase: "1" }, a3: unclear("A") });
  });

  test("a push without a phase belongs to the only phase of its lane", () => {
    const [lane] = history().lanes;
    expect(owners(history({ lanes: [{ ...lane!, phases: [{ id: "3", done: false }] }], pushes: [push("c0", "a3", { lane: "A" })] }))).toMatchObject({ a3: { phase: "3" } });
  });

  test("a gap belongs to its lane once every phase of the lane is done", () => {
    const [lane] = history().lanes;
    expect(owners(history({ lanes: [{ ...lane!, phases: [{ id: "1", done: true }] }] }))).toEqual({ a1: { phase: "1" }, a2: { phase: "1" }, a3: { phase: "1" } });
  });

  test("a phase gets no credit for what a started phase beside it may have left in the lane", () => {
    const found = owners(history({ pushes: [push("c0", "a3", { lane: "A", phase: "1", beside: ["3"] })], ticks: [{ phase: "1", commit: "a1" }] }));
    expect(found).toEqual({ a1: { phase: "1" }, a2: unclear("A"), a3: unclear("A") });
  });

  test("work pushed while its phase was unfinished needs a task closed after it, so moving the task away hides nothing", () => {
    const pushes = [push("c0", "a2", { lane: "A", phase: "1", unfinished: true }), push("a2", "a3", { lane: "A", phase: "1" })];
    expect(owners(history({ pushes }))).toMatchObject({ a1: unclear("A"), a2: unclear("A"), a3: { phase: "1" } });
    expect(owners(history({ pushes, ticks: [{ phase: "1", commit: "a3" }] }))).toEqual({ a1: { phase: "1" }, a2: { phase: "1" }, a3: { phase: "1" } });
  });

  test("what a pusher merged in from elsewhere is not the pusher's", () => {
    const base = history();
    const merge = { id: "m", parents: ["a3", "x1"], paths: [] };
    const foreign = { id: "x1", parents: ["c0"], paths: ["x1"] };
    const found = owners({ ...base, head: "m", commits: [merge, foreign, ...base.commits], differs: new Set([...base.differs, "x1"]),
      pushes: [push("c0", "m", { lane: "A", phase: "1" })] });
    expect(found.x1).toEqual({ unclear: "nobody recorded who brought it in" });
    expect(found.a1).toEqual({ phase: "1" });
  });

  test("a commit whose paths already match the default branch is no change", () => {
    expect(Object.keys(owners(history({ differs: new Set(["a2"]) })))).toEqual(["a2"]);
  });
});

describe("what a release would contain", () => {
  const phase = (id: string, overrides: Partial<ReleasePhase> = {}): ReleasePhase => ({ id, tasks: [`${id}.1`], commits: [`sha-${id}`], done: true, shipped: false, onBranch: "all", ...overrides });
  const open = (id: string) => phase(id, { done: false, onBranch: "none", tasks: [], commits: [] });
  const facts = (overrides: Partial<ReleaseFacts> = {}): ReleaseFacts => ({
    phases: [phase("1"), phase("2"), open("3"), open("4"), open("5")],
    changes: [{ commit: "sha-1", paths: ["a.ts"], owner: { phase: "1" } }, { commit: "sha-2", paths: ["b.ts"], owner: { phase: "2" } }],
    unexplained: [], dropped: [], writers: [], ...overrides,
  });
  const with3 = (three: ReleasePhase) => facts({ phases: [phase("1"), phase("2"), three] });

  test("two finished phases of five ship, and the other three are named as left out", () => {
    expect(releaseContents(facts())).toEqual({ kind: "eligible", leftOut: ["3", "4", "5"], dropped: [],
      phases: [{ id: "1", tasks: ["1.1"], commits: ["sha-1"] }, { id: "2", tasks: ["2.1"], commits: ["sha-2"] }] });
  });

  test("files a merge left as on the default branch are told and hold nothing up", () => {
    const dropped = [{ merge: "sha-m", paths: ["a.ts"] }, { merge: "sha-n", paths: ["b.ts"] }];
    expect(releaseContents(facts({ dropped }))).toMatchObject({ kind: "eligible", leftOut: ["3", "4", "5"], dropped });
  });

  test("a finished phase that was never merged back is brought in first; a shipped one isn't mentioned", () => {
    expect(releaseContents(with3(phase("3", { onBranch: "none" })))).toMatchObject({ kind: "blocked", ready: ["1", "2"], by: [{ phase: "3", why: "unmerged" }] });
    expect(releaseContents(with3(phase("3", { shipped: true })))).toMatchObject({ kind: "eligible", leftOut: [] });
  });

  test.each([
    ["unfinished work on the branch", with3({ ...open("3"), onBranch: "some" }), "3"],
    ["a finished phase half merged back", with3(phase("3", { onBranch: "some" })), "3"],
    ["an open question about work on the branch", with3(phase("3", { question: "Keep it?" })), "3"],
    ["a worker that can still push", facts({ writers: [{ phase: "4", session: "session s1" }] }), "4"],
  ])("%s blocks the whole release", (_, given, by) => {
    expect(releaseContents(given)).toMatchObject({ kind: "blocked", by: [{ phase: by }] });
  });

  test("a question about work that is not on the branch blocks nothing", () => {
    expect(releaseContents(with3({ ...open("3"), question: "Which colour?" })).kind).toBe("eligible");
  });

  test.each([
    ["a phase nobody can place", with3(phase("3", { onBranch: { unknown: "no commit is recorded" } })), "phase 3"],
    ["a change without an owner", facts({ changes: [{ commit: "0123456789", paths: ["x.ts"], owner: { unclear: "nobody recorded who brought it in" } }] }), "0123456 changes x.ts"],
    ["a change for a phase that ships elsewhere", facts({ changes: [{ commit: "0123456789", paths: ["x.ts"], owner: { phase: "9" } }] }), "phase 9"],
    ["a path no commit explains", facts({ unexplained: ["x.ts"] }), "x.ts"],
    ["a PR that already covers it", facts({ known: { number: 42, state: "open" } }), "#42"],
  ])("%s asks for reconciliation and says what", (_, given, names) => {
    expect(releaseContents(given)).toMatchObject({ kind: "reconcile", reason: expect.stringContaining(names) });
  });

  test("only fixes, or work the default branch already has, is nothing new", () => {
    expect(releaseContents(facts({ changes: [] }))).toEqual({ kind: "nothing-new" });
    expect(releaseContents(facts({ phases: [phase("1", { shipped: true }), open("3")], changes: [{ commit: "f", paths: ["ci.yml"], owner: "sitter" }] }))).toEqual({ kind: "nothing-new" });
  });
});
