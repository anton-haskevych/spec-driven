import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { gitAt, type Git } from "../core/git";
import { gatherCloseFacts, type CloseScope } from "../close/gather";
import { closeVerdict } from "../close/verdict";
import { ghClient } from "../pr/gh";
import { specLayout } from "../pr/groups";
import { mergeLane, pushLane, type LaneRef } from "../publish/merge-back";
import { phaseEdges, phaseState } from "./factories";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { reviewedLaneCases, type Workspace } from "./reviewed-lane-cases";
import { managedLaneChecks } from "./managed-lane";
import { stubRunner } from "./stub-runner";

// One origin for the file; each case uses its own spec, so its spec branch and lane are its own.
describe("merge-back (real git)", () => {
  let repo: TestRepo;
  let other: WorkingCopy;

  beforeAll(() => {
    repo = repoWithOrigin("spec-merge-back-");
    other = repo.clone("other");
  });
  afterAll(() => repo.cleanup());

  const git = () => gitAt(repo.dir, isolatedRunner);
  const onOrigin = (branch: string) => repo.git("--git-dir", repo.origin, "rev-parse", "--verify", "-q", `refs/heads/${branch}`);

  function laneFor(spec: string): LaneRef {
    repo.git("fetch", "-q", "origin");
    repo.git("push", "-q", "origin", `origin/main:refs/heads/feat/${spec}`);
    repo.git("fetch", "-q", "origin");
    repo.git("checkout", "-q", "-b", `feat/${spec}-pr-a`, `origin/feat/${spec}`);
    return { spec, branch: `feat/${spec}-pr-a`, specBranch: `feat/${spec}`, defaultBranch: "main" };
  }

  function landOn(branch: string, file: string, text: string): void {
    other.git("fetch", "-q", "origin");
    other.git("checkout", "-q", "-B", branch, `origin/${branch}`);
    other.write(file, text);
    other.commitAll(`${file} on ${branch}`);
    other.git("push", "-q", "origin", branch);
  }

  test("a lane that holds both branches merges nothing", () => {
    const lane = laneFor("holds");
    expect(mergeLane(git(), lane)).toEqual({ kind: "merged", specBranch: 0, main: 0 });
  });

  test("another lane's commits never count as this lane's own", () => {
    const lane = laneFor("siblings");
    const start = repo.git("rev-parse", "HEAD");
    landOn("feat/siblings", "sibling.md", "x");
    expect(mergeLane(git(), lane)).toMatchObject({ kind: "merged", specBranch: 1 });
    expect(repo.git("rev-list", "--count", "--first-parent", "--no-merges", start + "..HEAD")).toBe("0");
  });

  test("merges the spec branch, then main, and counts what came in", () => {
    const lane = laneFor("clean");
    landOn("feat/clean", "clean/spec.txt", "s\n");
    landOn("main", "clean/main.txt", "m\n");
    expect(mergeLane(git(), lane)).toEqual({ kind: "merged", specBranch: 1, main: 1 });
    expect(repo.git("merge-base", "--is-ancestor", "origin/main", "HEAD")).toBe("");
    expect(repo.git("merge-base", "--is-ancestor", "origin/feat/clean", "HEAD")).toBe("");
  });

  test("a conflict with main is left in progress with its paths, and --push refuses until it is committed", () => {
    const lane = laneFor("conflict");
    repo.write("conflict/a.txt", "lane\n");
    repo.commitAll("lane edit");
    landOn("main", "conflict/a.txt", "main\n");
    expect(mergeLane(git(), lane)).toEqual({ kind: "conflict", with: "main", paths: ["conflict/a.txt"] });
    expect(pushLane(git(), lane)).toEqual({ kind: "refused", reason: "a merge is in progress here; resolve it and commit first" });
    repo.git("merge", "--abort");
  });

  test("--push lands the lane on the spec branch as a fast-forward and pushes the lane to its own name", () => {
    const lane = laneFor("push");
    repo.write("push/a.txt", "a\n");
    repo.commitAll("phase work");
    const head = repo.git("rev-parse", "HEAD");
    expect(pushLane(git(), lane)).toEqual({ kind: "pushed", commits: 1 });
    expect(onOrigin("feat/push")).toBe(head);
    expect(onOrigin("feat/push-pr-a")).toBe(head);
  });

  test("--push refuses when HEAD lacks the spec branch's tip: run merge-back again", () => {
    const lane = laneFor("behind");
    landOn("feat/behind", "behind/other-lane.txt", "o\n");
    repo.write("behind/a.txt", "a\n");
    repo.commitAll("phase work");
    expect(pushLane(git(), lane)).toEqual({ kind: "moved" });
  });

  test("close rechecks both lane refs after a deletion and a restart from main, then accepts the retry", () => {
    const lane = laneFor("retry");
    const spec = { name: lane.spec, dir: `${repo.dir}/docs/specs/${lane.spec}` };
    const phases = [phaseState({ edges: phaseEdges({ declared: true, pr: "A" }) })];
    const layout = specLayout({ spec, phases, hasProgress: true }, { cutFrom: "c0", shipAlone: [] });
    const scope: CloseScope = {
      ...lane, specDir: "docs/specs/retry/", also: [], docs: "branch", readBoard: () => ({ ok: true, value: undefined }),
      layout, lane: { spec: lane.spec, specBranch: lane.specBranch, laneOpen: true },
    };
    const gh = ghClient(repo.dir, stubRunner([[["gh", "pr", "view", lane.specBranch], { code: 1, stderr: "no pull requests found" }]]));
    const close = () => closeVerdict(gatherCloseFacts({ git: git(), gh }, scope));
    repo.write("retry/a.txt", "lane\n");
    repo.commitAll("lane work");
    expect(pushLane(git(), lane).kind).toBe("pushed");
    expect(close().kind).toBe("unopened");
    other.git("push", "-q", "origin", "--delete", lane.specBranch);
    expect(close()).toMatchObject({ kind: "blocked", blocker: { code: "unreadable" } });
    other.git("push", "-q", "origin", `main:refs/heads/${lane.specBranch}`);
    repo.git("branch", `origin/${lane.specBranch}`);
    expect(close()).toMatchObject({ kind: "blocked", blocker: { code: "not-merged-back" } });
    expect(pushLane(git(), lane).kind).toBe("pushed");
    expect(close().kind).toBe("unopened");
    other.git("push", "-q", "origin", "--delete", lane.branch);
    expect(close()).toMatchObject({ kind: "blocked", blocker: { code: "unreadable" } });
  }, 30_000);

  test("a spec branch that moves between the check and the push is refused as moved; the lane is already saved", () => {
    const lane = laneFor("race");
    repo.write("race/a.txt", "a\n");
    repo.commitAll("phase work");
    const head = repo.git("rev-parse", "HEAD");
    const racing = beforeLease(git(), () => landOn("feat/race", "race/other.txt", "o\n"));
    expect(pushLane(racing, lane)).toEqual({ kind: "moved" });
    expect(onOrigin("feat/race-pr-a")).toBe(head);
    expect(onOrigin("feat/race")).not.toBe(head);
  });

  test("docs publish after the push, and a refusal never undoes it", () => {
    const lane = laneFor("docs");
    repo.write("docs/a.txt", "a\n");
    repo.commitAll("phase work");
    const head = repo.git("rev-parse", "HEAD");
    expect(pushLane(git(), lane, () => ({ ok: false, reason: "diverged on main in docs/specs/docs/CLAUDE.md" }))).toEqual({
      kind: "pushed",
      commits: 1,
      docs: { ok: false, reason: "diverged on main in docs/specs/docs/CLAUDE.md" },
    });
    expect(onOrigin("feat/docs")).toBe(head);
  });

  const published = { kind: "published" as const, sha: "m", main: "m", snapshot: "s", files: [], deleted: [], snapshotMerged: { ok: true as const, value: undefined } };

  test("a publish that merged its snapshot back here is saved to the lane's own name and to the spec branch", () => {
    const lane = laneFor("resave");
    repo.write("docs/b.txt", "b\n");
    repo.commitAll("phase work");
    const publish = () => {
      repo.write("docs/specs/resave/design.md", "snapshot\n");
      repo.commitAll("merge the snapshot back");
      return { ok: true as const, value: published };
    };

    const result = pushLane(git(), lane, publish);
    expect(result).toMatchObject({ kind: "pushed", commits: 1 });
    expect(result).not.toHaveProperty("unsaved");
    const head = repo.git("rev-parse", "HEAD");
    expect(onOrigin("feat/resave-pr-a")).toBe(head);
    expect(onOrigin("feat/resave")).toBe(head);
  });

  test("a spec branch that moves before the snapshot merge lands keeps the lane saved and says the next --push carries it", () => {
    const lane = laneFor("resave-race");
    repo.write("docs/c.txt", "c\n");
    repo.commitAll("phase work");
    const publish = () => {
      repo.write("docs/specs/resave-race/design.md", "snapshot\n");
      repo.commitAll("merge the snapshot back");
      landOn("feat/resave-race", "docs/other-lane.txt", "other\n");
      return { ok: true as const, value: published };
    };

    const result = pushLane(git(), lane, publish);
    expect(result).toMatchObject({ kind: "pushed", commits: 1, unsaved: "feat/resave-race moved" });
    expect(onOrigin("feat/resave-race-pr-a")).toBe(repo.git("rev-parse", "HEAD"));
  });

  managedLaneChecks({ repo: () => repo, runner: isolatedRunner, landOn });
});

describe("scoped lane through coordination", () => {
  const roots: Workspace[] = [];
  const protocol = process.env.GIT_ALLOW_PROTOCOL;
  beforeAll(() => {
    process.env.GIT_ALLOW_PROTOCOL = "file";
    for (let i = 0; i < 10; i++) {
      const repo = repoWithOrigin("spec-reviewed-");
      roots.push({ repo, other: repo.clone("incoming") });
    }
  }, 30_000);
  afterAll(() => {
    for (const { repo } of roots) repo.cleanup();
    if (protocol === undefined) delete process.env.GIT_ALLOW_PROTOCOL;
    else process.env.GIT_ALLOW_PROTOCOL = protocol;
  });
  reviewedLaneCases(roots, { runner: isolatedRunner, asyncRunner: isolatedAsyncRunner });
});

function beforeLease(git: Git, race: () => void): Git {
  return {
    run(args, options) {
      if (args[0] === "push" && args.some((arg) => arg.startsWith("--force-with-lease="))) race();
      return git.run(args, options);
    },
    out: (args, options) => git.out(args, options),
  };
}
