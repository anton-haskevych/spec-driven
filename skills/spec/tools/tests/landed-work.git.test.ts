import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, renameSync } from "node:fs";
import { heldClaim } from "./factories";
import { gitAt } from "../core/git";
import { finishedLine } from "../crew/finished-line";
import { neededCodeNotes } from "../crew/needed-code";
import { phaseLanded, reachedOn, unlandedWork } from "../crew/read-landed-work";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import type { PrDoc } from "../plan/docs/pr-doc";
import { prDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { specLayout } from "../pr/groups";
import { viewOf } from "./fake-record";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { joinedDocs, phaseDoc, prDoc, task } from "./record-factories";

const SHARED = "feat/alpha";
let repo: TestRepo, lane: WorkingCopy, beta: { tree: WorkingCopy; main: WorkingCopy }, omega: { code: WorkingCopy; check: WorkingCopy; main: WorkingCopy };
const heads: Record<"ticked" | "merged" | "snapshot" | "fix", string> = { ticked: "", merged: "", snapshot: "", fix: "" };
const reached = (branch = SHARED) => reachedOn(gitAt(repo.dir, isolatedRunner), branch);
const commitOn = (copy: WorkingCopy, message: string) => {
  copy.write(message + ".txt", message);
  copy.commitAll(message);
  return copy.git("rev-parse", "HEAD");
};

// One lane: a merged-back tick, a local docs snapshot merge on top of it, then a fix nobody merged back.
beforeAll(() => {
  repo = repoWithOrigin("landed-work-");
  repo.git("push", "-q", "origin", "HEAD:refs/heads/" + SHARED);
  lane = repo.addWorktree("lane", "feat/alpha-pr-a");
  heads.ticked = commitOn(lane, "task");
  heads.merged = commitOn(lane, "handoff");
  lane.git("push", "-q", "origin", "HEAD:refs/heads/" + SHARED);
  const main = repo.clone("elsewhere");
  commitOn(main, "docs");
  main.git("push", "-q", "origin", "HEAD:main");
  lane.git("fetch", "-q", "origin");
  lane.git("merge", "-q", "--no-ff", "--no-edit", "origin/main");
  heads.snapshot = lane.git("rev-parse", "HEAD");
  heads.fix = commitOn(lane, "late fix");
  beta = { tree: repo.addWorktree("beta", "feat/beta-pr-a"), main: repo.clone("beta-main") };
  omega = { code: repo.addWorktree("omega-a", "feat/omega-pr-a"), check: repo.addWorktree("omega-9", "work/omega/9"), main: repo.clone("omega-main") };
});
afterAll(() => { repo.cleanup(); });

test("a tick counts by its full or short commit, and a commit this clone lacks is unread, not missing", () => {
  const { commit } = reached();
  expect(commit(heads.ticked)).toBeTrue();
  expect(commit(heads.ticked.slice(0, 8))).toBeTrue();
  expect(commit(heads.fix)).toBeFalse();
  expect(commit("d".repeat(40))).toEqual({ unread: expect.stringContaining("not in this clone") });
});

test("a launch is judged by the lane's own commits, so a local snapshot merge is fine and a late fix is not", () => {
  const { launch } = reached();
  expect(launch(heads.merged)).toBeTrue();
  expect(launch(heads.snapshot)).toBeTrue();
  // Also the end of a second worker that started on the fix and made nothing itself.
  expect(launch(heads.fix)).toBeFalse();
});

test("without origin what the last copy holds still counts, and the rest is unread", () => {
  expect(reached("feat/gone").commit(heads.ticked)).toEqual({ unread: expect.stringContaining("feat/gone") });
  expect(existsSync(repo.origin)).toBeTrue();
  renameSync(repo.origin, repo.origin + ".away");
  try {
    const { commit, launch } = reached();
    expect(commit(heads.ticked)).toBeTrue();
    expect(commit(heads.fix)).toEqual({ unread: expect.stringContaining("cannot read " + SHARED) });
    expect(launch(heads.fix)).toEqual({ unread: expect.stringContaining("cannot read " + SHARED) });
  } finally { renameSync(repo.origin + ".away", repo.origin); }
});

test("a lane that went on after a squash merge owes only what came later", () => {
  const spec = "beta", shared = "crew/beta-0123456789ab";
  const { tree, main } = beta;
  const shipped = commitOn(tree, "beta one");
  main.git("fetch", "-q", tree.dir, "HEAD");
  main.git("merge", "-q", "--squash", "FETCH_HEAD");
  main.git("commit", "-qm", "beta (#7)");
  main.git("push", "-q", "origin", "HEAD:main", "HEAD:refs/heads/" + shared);
  const later = commitOn(tree, "beta two");

  const merges = [{ number: 7, head: shipped, mergedSha: main.git("rev-parse", "HEAD"), tasks: ["1.1"] }];
  const done = (id: string, commit: string) => task({ id, done: true, evidence: commit + " on origin/feat/beta-pr-a" });
  const world = (phases: PhaseDoc[], docs: PrDoc[] = [prDoc({ group: "A" })]) => {
    const plans = planSourceOf({ kind: "read", live: true, view: viewOf({
      ...joinedDocs(spec, phases, { layout: 5, specBranch: { cutFrom: "0123456789ab".padEnd(40, "0"), isolated: true, shipAlone: ["S"] } }),
      ...Object.fromEntries(docs.map(doc => [prDocPath(spec, doc.group), doc])) }) });
    const state = plans.state({ name: spec, dir: "/nowhere/" + spec });
    return { plans, states: new Map([[spec, state]]), layouts: new Map([[spec, specLayout(state, plans.joined(spec)?.spec.specBranch)]]),
      phaseTasks: (_: string, id: string) => plans.joined(spec)?.phases.find(phase => phase.id === id)?.tasks };
  };
  const landed = (phases: PhaseDoc[], endHead: string, docs?: PrDoc[]) => phaseLanded(world(phases, docs), { spec, phase: "1" }, { endHead }, repo.dir, isolatedRunner);
  const unproven = phaseDoc({ id: "1", pr: "A", tasks: [done("1.1", shipped)] });
  const phase = { ...unproven, merges };
  const grown = { ...phase, tasks: [...phase.tasks, done("1.2", later)] };

  expect(landed([unproven], shipped)).toMatchObject({ kind: "unfinished", missing: "merge-back" });
  expect(landed([phase], shipped)).toEqual({ kind: "landed" });
  expect(landed([grown], later)).toMatchObject({ kind: "unfinished", missing: "merge-back" });
  // A worker who only found its new work already there leaves a folder that still ends in the squashed history.
  const elsewhere = { ...phase, tasks: [...phase.tasks, done("1.2", main.git("rev-parse", "HEAD"))] };
  expect(landed([elsewhere], shipped)).toEqual({ kind: "landed" });
  tree.git("fetch", "-q", "origin");
  tree.git("merge", "-q", "--no-edit", "-X", "ours", "origin/" + shared);
  tree.git("push", "-q", "origin", "HEAD:refs/heads/" + shared);
  expect(landed([grown], later)).toEqual({ kind: "landed" });

  // Shipped alone and merged before merges were proven, with a task that has no commit.
  const alone = phaseDoc({ id: "1", pr: "S", tasks: [done("1.1", later), task({ id: "1.2", done: true, evidence: "seen by Anton" })] });
  expect(landed([alone], "e".repeat(40), [prDoc({ group: "S", number: 5, state: "merged", mergedSha: "f".repeat(40) })])).toEqual({ kind: "landed" });
}, 30_000);

describe.each([["one shared branch", "gamma", { cutFrom: "c".repeat(40), shipAlone: [] }], ["no shared branch", "delta", undefined]])("a finished check with %s", (_, spec, specBranch) => {
  const branch = `work/${spec}/9`, DOC = `docs/specs/${spec}/research/seen.md`;
  let tree: WorkingCopy, main: WorkingCopy;
  const plans = planSourceOf({ kind: "read", live: true, view: viewOf(joinedDocs(spec, [phaseDoc({ id: "1", pr: "A" }),
    phaseDoc({ id: "9", work: "check", code: false, needs: ["1"], tasks: [task({ id: "9.1", done: true, evidence: "2026-12-29 seen" })] })], specBranch && { specBranch })) });
  const state = plans.state({ name: spec, dir: "/nowhere/" + spec }), layouts = new Map([[spec, specLayout(state, plans.joined(spec)?.spec.specBranch)]]);
  const asked = (claims = [] as ReturnType<typeof heldClaim>[]) => {
    const world = { plans, claims, states: new Map([[spec, state]]), layouts };
    const landed = phaseLanded(world, { spec, phase: "9" }, undefined, repo.dir, isolatedRunner);
    // Whoever waits for the phase hears the same.
    expect(unlandedWork(world, [spec], { workers: [] }, repo.dir, isolatedRunner).map((work) => work.landed)).toEqual(landed.kind === "landed" ? [] : [landed]);
    return landed;
  };
  const LANDED = { kind: "landed" } as const, UNFINISHED = { kind: "unfinished", missing: "finish" } as const;

  beforeAll(() => {
    main = repo.clone(spec + "-main");
    main.write(`docs/specs/${spec}/design.md`, "the design");
    main.commitAll("design");
    main.git("push", "-q", "origin", "HEAD:main", `HEAD:refs/heads/feat/${spec}`);
    repo.git("fetch", "-q", "origin");
    repo.git("reset", "-q", "--hard", "origin/main");
    tree = repo.addWorktree(spec, branch);
  });

  test("it landed once its branch is on origin and its documents are on main, and a script beside them changes nothing", () => {
    tree.write(DOC, "March is there");
    tree.write("scripts/look.ts", "look();");
    expect(asked()).toEqual(UNFINISHED);
    tree.commitAll("what it saw");
    expect(asked()).toEqual(UNFINISHED);
    tree.git("push", "-q", "origin", branch);
    expect(asked()).toEqual(UNFINISHED);
    main.write(DOC, "March is there");
    main.commitAll("publish");
    main.git("push", "-q", "origin", "HEAD:main");
    expect(asked()).toEqual(LANDED);
    // Two later documents that nobody sent: one is not even committed.
    tree.write(DOC, "April too");
    expect(asked()).toEqual(UNFINISHED);
    tree.git("checkout", "-q", "--", DOC);
    expect(asked()).toEqual(LANDED);
  });

  test("while a session has it, or origin can't be read, nobody can tell", () => {
    expect(asked([heldClaim("remote", { spec, phase: "9" })])).toMatchObject({ kind: "unknown" });
    renameSync(repo.origin, repo.origin + ".away");
    try { expect(asked()).toMatchObject({ kind: "unknown" }); } finally { renameSync(repo.origin + ".away", repo.origin); }
  });

  test("a folder that somebody removed leaves its branch, and what is only there did not land", () => {
    tree.write("late.txt", "late");
    tree.commitAll("late");
    repo.git("worktree", "remove", tree.dir);
    expect(asked()).toEqual(UNFINISHED);
    repo.git("branch", "-q", "-D", branch);
    expect(asked()).toEqual(LANDED);
  });
});

test("a check hears of needed code its folder lacks and where it is, and the overseer of its own leftovers only", () => {
  const spec = "omega", { code, check: tree, main } = omega, built = commitOn(code, "omega code");
  code.git("push", "-q", "origin", "HEAD");
  const plans = planSourceOf({ kind: "read", live: true, view: viewOf(joinedDocs(spec, [phaseDoc({ id: "1", pr: "A", tasks: [task({ id: "1.1", done: true, evidence: built + " on origin/feat/omega-pr-a" })] }),
    phaseDoc({ id: "9", work: "check", code: false, needs: ["1"], tasks: [task({ id: "9.1", done: true, evidence: "2026-12-29 staging shows\nMarch" })] })])) });
  const state = plans.state({ name: spec, dir: "/nowhere/omega" }), layout = specLayout(state);
  const world = { plans, states: new Map([[spec, state]]), layouts: new Map([[spec, layout]]), phaseTasks: (_: string, id: string) => plans.joined(spec)?.phases.find((phase) => phase.id === id)?.tasks };
  const git = gitAt(tree.dir, isolatedRunner), notes = () => neededCodeNotes(git, world, { spec, phase: "9" });
  expect(notes()).toEqual([expect.stringMatching(/^The code of omega 1, which this phase needs, is not in this folder\. It is on feat\/omega-pr-a: look there/)]);
  expect(neededCodeNotes(git, world, { spec, phase: "1" })).toEqual([]);

  const line = () => finishedLine(gitAt(repo.dir, isolatedRunner), { spec, layout, place: layout.ownPlaces.get("9")!, tasks: world.phaseTasks(spec, "9")!, landed: { kind: "landed" }, head: tree.git("rev-parse", "HEAD") }, { main: "main", mergedShared: [] });
  // The folder only moved forward to the other branch, and later main came in with a merge.
  tree.git("merge", "-q", "--ff-only", "feat/omega-pr-a");
  expect(notes()).toEqual([]);
  expect(line()).toBe("omega 9 finished · 2026-12-29 staging shows March");
  tree.write("docs/specs/omega/seen.md", "March");
  tree.write("scripts/look.ts", "look();");
  tree.commitAll("what it saw");
  main.git("pull", "-q", "origin", "main");
  commitOn(main, "somebody else's");
  main.git("push", "-q", "origin", "HEAD:main");
  repo.git("fetch", "-q", "origin");
  tree.git("merge", "-q", "--no-ff", "--no-edit", "origin/main");
  expect(line()).toBe("omega 9 finished · 2026-12-29 staging shows March · 1 file stays on work/omega/9 and doesn't ship: scripts/look.ts. Next: add a code phase to keep it");
});
