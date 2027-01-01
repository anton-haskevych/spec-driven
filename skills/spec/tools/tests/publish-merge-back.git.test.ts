import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { gitAt, type Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import { gatherCloseFacts } from "../close/gather";
import type { CloseScope } from "../close/scope";
import { closeVerdict } from "../close/verdict";
import { specLayout } from "../pr/groups";
import { mergeLane, pushLane, type LaneRef } from "../publish/merge-back";
import { phaseEdges, phaseState } from "./factories";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";

const open = () => undefined;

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
    expect(pushLane(git(), lane, open)).toEqual({ kind: "refused", reason: "a merge is in progress here; resolve it and commit first" });
    repo.git("merge", "--abort");
  });

  test("--push lands the lane on the spec branch as a fast-forward and pushes the lane to its own name", () => {
    const lane = laneFor("push");
    repo.write("push/a.txt", "a\n");
    repo.commitAll("phase work");
    const head = repo.git("rev-parse", "HEAD");
    expect(pushLane(git(), lane, open)).toEqual({ kind: "pushed", commits: 1 });
    expect(onOrigin("feat/push")).toBe(head);
    expect(onOrigin("feat/push-pr-a")).toBe(head);
  });

  test("--push refuses when HEAD lacks the spec branch's tip: run merge-back again", () => {
    const lane = laneFor("behind");
    landOn("feat/behind", "behind/other-lane.txt", "o\n");
    repo.write("behind/a.txt", "a\n");
    repo.commitAll("phase work");
    expect(pushLane(git(), lane, open)).toEqual({ kind: "moved" });
  });

  test("close rechecks both lane refs after a deletion and a restart from main, then accepts the retry", () => {
    const lane = laneFor("retry");
    const spec = { name: lane.spec, dir: `${repo.dir}/docs/specs/${lane.spec}` };
    const phases = [phaseState({ edges: phaseEdges({ declared: true, pr: "A" }) })];
    const layout = specLayout({ spec, phases, hasProgress: true }, { cutFrom: "c0", shipAlone: [] });
    const scope: CloseScope = {
      ...lane, specDir: "docs/specs/retry/", also: [], docs: "branch", isPlaced: false,
      plan: { ok: true, value: { layout, lane: { spec: lane.spec, specBranch: lane.specBranch, laneOpen: true },
        readBoard: () => ({ ok: true, value: undefined }), readWork: () => ({ worked: { ok: true, value: [] }, elsewhere: [], doctor: [], isJoined: true }) } },
    };
    // As right after a look at origin.
    const tipsOf = (branch: string) => {
      const [tip] = repo.git("ls-remote", "origin", `refs/heads/${branch}`).split("\t");
      if (tip) repo.git("fetch", "-q", "origin", tip);
      return tip ? [tip] : [];
    };
    const origin = { ok: true as const, value: { readAt: Date.now(), tipsOf, prOf: () => ({ ok: true as const, value: undefined }), mergedHeadOf: () => undefined, leavesByItself: () => false } };
    const close = () => closeVerdict(gatherCloseFacts({ git: git(), origin }, scope));
    repo.write("retry/a.txt", "lane\n");
    repo.commitAll("lane work");
    expect(pushLane(git(), lane, open).kind).toBe("pushed");
    expect(close()).toMatchObject({ where: { kind: "unopened" } });
    other.git("push", "-q", "origin", "--delete", lane.specBranch);
    expect(close()).toMatchObject({ kind: "blocked", open: expect.arrayContaining([expect.objectContaining({ code: "unreadable" })]) });
    other.git("push", "-q", "origin", `main:refs/heads/${lane.specBranch}`);
    repo.git("branch", `origin/${lane.specBranch}`);
    expect(close()).toMatchObject({ kind: "blocked", open: expect.arrayContaining([expect.objectContaining({ code: "not-merged-back" })]) });
    expect(pushLane(git(), lane, open).kind).toBe("pushed");
    expect(close()).toMatchObject({ where: { kind: "unopened" } });
    other.git("push", "-q", "origin", "--delete", lane.branch);
    expect(close()).toMatchObject({ kind: "blocked", open: expect.arrayContaining([expect.objectContaining({ code: "unreadable" })]) });
  }, 30_000);

  test("a spec branch that moves between the check and the push is refused as moved; the lane is already saved", () => {
    const lane = laneFor("race");
    repo.write("race/a.txt", "a\n");
    repo.commitAll("phase work");
    const head = repo.git("rev-parse", "HEAD");
    const racing = beforeLease(git(), () => landOn("feat/race", "race/other.txt", "o\n"));
    expect(pushLane(racing, lane, open)).toEqual({ kind: "moved" });
    expect(onOrigin("feat/race-pr-a")).toBe(head);
    expect(onOrigin("feat/race")).not.toBe(head);
  });

  test("docs publish after the push, and a refusal never undoes it", () => {
    const lane = laneFor("docs");
    repo.write("docs/a.txt", "a\n");
    repo.commitAll("phase work");
    const head = repo.git("rev-parse", "HEAD");
    expect(pushLane(git(), lane, open, () => ({ ok: false, reason: "diverged on main in docs/specs/docs/CLAUDE.md" }))).toEqual({
      kind: "pushed",
      commits: 1,
      docs: { ok: false, reason: "diverged on main in docs/specs/docs/CLAUDE.md" },
    });
    expect(onOrigin("feat/docs")).toBe(head);
  });

  const published = { kind: "published" as const, sha: "m", main: "m", snapshot: "s", files: [], deleted: [], snapshotMerged: { ok: true as const, value: undefined } };

  test("a failed count never proves a merge, initial save or snapshot save", () => {
    const lane = laneFor("unknown");
    const base = onOrigin(lane.specBranch);
    repo.write("work", "lane");
    repo.commitAll("work");
    const raw = git();
    let broken = true;
    const unread: Git = { ...raw, out: (args: readonly string[], opts = {}) => broken && args.includes("--count") ? { ok: false, reason: "unreadable" } : networkGit(raw).out(args, opts) };
    expect(mergeLane(unread, lane).kind).toBe("refused");
    expect(pushLane(unread, lane, open).kind).toBe("refused");
    expect(onOrigin(lane.specBranch)).toBe(base);
    broken = false;
    const head = repo.git("rev-parse", "HEAD");
    const result = pushLane(unread, lane, open, () => {
      repo.write("work", "snapshot");
      repo.commitAll("snapshot");
      broken = true;
      return { ok: true, value: published };
    });
    expect(result).toHaveProperty("unsaved");
    expect(onOrigin(lane.specBranch)).toBe(head);
  });

  test("a lost lease reply followed by a peer descendant needs no more pushes", () => {
    const lane = laneFor("peer");
    repo.write("first", "my work");
    repo.commitAll("first");
    const raw = git(), writes: string[] = [];
    const lost: Git = { ...raw, run(args: readonly string[], opts = {}) {
      const result = networkGit(raw).run(args, opts);
      if (args[0] !== "push") return result;
      writes.push(args.at(-1)!);
      if (!args.at(-1)?.endsWith(":" + "refs/heads/" + lane.specBranch)) return result;
      landOn(lane.specBranch, "peer", "also here");
      return { code: 128, stdout: "", stderr: "disconnected" };
    } };
    expect(pushLane(lost, lane, open).kind).toBe("pushed");
    expect(pushLane(lost, lane, open)).toEqual({ kind: "pushed", commits: 0 });
    expect(writes).toHaveLength(2);
    for (const path of ["first", "peer"]) expect(repo.git("show", onOrigin(lane.specBranch) + ":" + path)).toBe(path === "first" ? "my work" : "also here");
  });

  test("a publish that merged its snapshot back here is saved to the lane's own name and to the spec branch", () => {
    const lane = laneFor("resave");
    repo.write("docs/b.txt", "b\n");
    repo.commitAll("phase work");
    const publish = () => {
      repo.write("docs/specs/resave/design.md", "snapshot\n");
      repo.commitAll("merge the snapshot back");
      return { ok: true as const, value: published };
    };

    const result = pushLane(git(), lane, open, publish);
    expect(result).toMatchObject({ kind: "pushed", commits: 1 });
    expect(result).not.toHaveProperty("unsaved");
    const head = repo.git("rev-parse", "HEAD");
    expect(onOrigin("feat/resave-pr-a")).toBe(head);
    expect(onOrigin("feat/resave")).toBe(head);
  });

  test.each([false, true])("a peer moves the spec branch during publication, contains snapshot %s", included => {
    const lane = laneFor("resave-race-" + included);
    const attempts: string[] = [];
    repo.write("docs/c.txt", "c\n");
    repo.commitAll("phase work");
    const publish = () => {
      repo.write("docs/specs/" + lane.spec + "/design.md", "snapshot\n");
      repo.commitAll("merge the snapshot back");
      if (included) repo.git("push", "-q", "origin", "HEAD:refs/heads/" + lane.specBranch);
      landOn(lane.specBranch, "docs/other-lane.txt", "other\n");
      return { ok: true as const, value: published };
    };

    const result = pushLane(git(), lane, open, publish, { before: (_, to) => attempts.push(to), refused() {} });
    expect(result).toMatchObject({ kind: "pushed", commits: 1 });
    expect(result.kind === "pushed" && result.unsaved).toBe(included ? undefined : lane.specBranch + " moved");
    expect(onOrigin(lane.branch)).toBe(repo.git("rev-parse", "HEAD"));
    expect(repo.git("show", onOrigin(lane.specBranch) + ":docs/other-lane.txt")).toBe("other");
    expect(attempts).toEqual([repo.git("rev-parse", "HEAD^")]);
  });

});

function beforeLease(git: Git, race: () => void): Git {
  return {
    run(args: readonly string[], options = {}) {
      if (args[0] === "push" && args.some((arg) => arg.startsWith("--force-with-lease="))) race();
      return networkGit(git).run(args, options);
    },
    out: (args: readonly string[], options = {}) => networkGit(git).out(args, options),
  };
}
