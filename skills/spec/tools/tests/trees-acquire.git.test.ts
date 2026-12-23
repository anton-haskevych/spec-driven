import { pausedPlacement } from "./crew-parallel-git";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { addTree } from "../trees/acquire";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";

describe("addTree (real git)", () => {
  let repo: TestRepo;
  let root: string;
  const name = { branch: "feat/s-pr-b", folder: "s-pr-b" };
  const git = () => gitAt(repo.dir, isolatedRunner);
  const acquire = (base: string) => addTree(git(), name, root, { cwd: repo.dir, runner: isolatedAsyncRunner, base, fetchTimeoutMs: 10_000, beforeAdd: () => undefined });
  const headOf = (dir: string) => isolatedRunner.run(["git", "rev-parse", "HEAD"], { cwd: dir }).stdout.trim();

  beforeEach(() => {
    repo = repoWithOrigin("spec-trees-acquire-");
    root = join(repo.root, "trees");
  });
  afterEach(() => repo.cleanup());
  test.each(["git", "host"] as const)("sibling receipt survives a paused %s child", stage => pausedPlacement(repo, stage, isolatedRunner, isolatedAsyncRunner), 20000);

  test("cuts a new branch from freshly fetched origin, never from local HEAD", async () => {
    const other = repo.clone("other");
    other.write("moved.md", "x");
    other.commitAll("main moved on");
    other.git("push", "-q", "origin", "main");
    repo.write("local-only.md", "x");
    repo.commitAll("unpushed local work");

    const added = await acquire("main");
    expect(added).toEqual({ ok: true, value: { kind: "created", path: join(root, "s-pr-b") } });
    expect(headOf(join(root, "s-pr-b"))).toBe(other.git("rev-parse", "HEAD"));
  });

  test("cuts from the base it is given: a lane from origin/feat/<spec>, not main", async () => {
    const other = repo.clone("other");
    other.git("checkout", "-q", "-b", "feat/s");
    other.write("spec-branch.md", "x");
    other.commitAll("on the spec branch");
    other.git("push", "-q", "origin", "feat/s");

    const added = await acquire("feat/s");
    expect(added).toEqual({ ok: true, value: { kind: "created", path: join(root, "s-pr-b") } });
    expect(headOf(join(root, "s-pr-b"))).toBe(other.git("rev-parse", "HEAD"));
  });

  test("a base missing on origin is refused by name", async () => {
    expect(await acquire("feat/none")).toEqual({ ok: false, reason: "no origin/feat/none to branch from" });
  });

  test("offline: cuts from the last fetched origin and says so", async () => {
    repo.git("remote", "set-url", "origin", join(repo.root, "missing.git"));
    const added = await acquire("main");
    expect(added.ok && added.value.kind).toBe("created");
    expect(added.ok && added.value.offline).toStartWith("git fetch failed");
  });

  test("a local branch without a tree keeps its commits", async () => {
    repo.git("branch", "feat/s-pr-b");
    const tip = repo.git("rev-parse", "feat/s-pr-b");
    expect(await acquire("main")).toEqual({ ok: true, value: { kind: "reused-branch", path: join(root, "s-pr-b") } });
    expect(headOf(join(root, "s-pr-b"))).toBe(tip);
  });

  test("a branch only on origin is taken over and tracks it", async () => {
    const other = repo.clone("other");
    other.git("checkout", "-q", "-b", "feat/s-pr-b");
    other.write("their.md", "x");
    other.commitAll("their work");
    other.git("push", "-q", "origin", "feat/s-pr-b");

    expect(await acquire("main")).toEqual({ ok: true, value: { kind: "took-over", path: join(root, "s-pr-b") } });
    const tree = join(root, "s-pr-b");
    expect(headOf(tree)).toBe(other.git("rev-parse", "HEAD"));
    expect(isolatedRunner.run(["git", "rev-parse", "--abbrev-ref", "@{upstream}"], { cwd: tree }).stdout.trim()).toBe("origin/feat/s-pr-b");
  });

  // An earlier worker's lane: its folder is deleted by hand, so Git still lists it.
  async function deletedLane(commit = "worker") {
    const added = await acquire("main");
    if (!added.ok) throw Error(added.reason);
    const tree = added.value.path;
    const inTree = (...args: string[]) => isolatedRunner.run(["git", ...args], { cwd: tree });
    inTree("commit", "-q", "--allow-empty", "-m", commit);
    inTree("push", "-q", "origin", "feat/s-pr-b");
    const published = headOf(tree);
    return { tree, inTree, published, drop: () => rmSync(tree, { recursive: true }) };
  }
  const pushedElsewhere = () => {
    const other = repo.clone("other");
    other.git("checkout", "-q", "feat/s-pr-b");
    other.write("later.md", "x");
    other.commitAll("pushed from another computer");
    other.git("push", "-q", "origin", "feat/s-pr-b");
    return other.git("rev-parse", "HEAD");
  };

  test("a deleted folder is made again with the newest of the local and the published branch", async () => {
    const lane = await deletedLane();
    lane.inTree("commit", "-q", "--allow-empty", "-m", "never pushed");
    const local = headOf(lane.tree);
    lane.drop();
    expect(await acquire("main")).toEqual({ ok: true, value: { kind: "reused-branch", path: lane.tree } });
    expect(headOf(lane.tree), "local commits stay").toBe(local);

    lane.inTree("reset", "-q", "--hard", lane.published);
    lane.drop();
    const newer = pushedElsewhere();
    expect(await acquire("main")).toEqual({ ok: true, value: { kind: "reused-branch", path: lane.tree } });
    expect(headOf(lane.tree), "a branch that is behind is brought up to date").toBe(newer);
  });

  test("a branch that went two ways keeps the local commits and says what is missing", async () => {
    const lane = await deletedLane();
    lane.inTree("commit", "-q", "--allow-empty", "-m", "never pushed");
    const local = headOf(lane.tree);
    lane.drop();
    pushedElsewhere();
    expect(await acquire("main")).toEqual({ ok: true, value: { kind: "reused-branch", path: lane.tree,
      freshness: { kind: "behind", commits: 1, why: "it also has 1 commit of its own", merge: true } } });
    expect(headOf(lane.tree)).toBe(local);
  });

  test("a kept branch says that nobody could look at the published one", async () => {
    const lane = await deletedLane();
    lane.drop();
    repo.git("remote", "set-url", "origin", join(repo.root, "missing.git"));
    expect(await acquire("main")).toMatchObject({ ok: true, value: { kind: "reused-branch", freshness: { kind: "unknown", why: expect.stringContaining("origin/feat/s-pr-b could not be read") } } });
  });

  test("a published branch that cannot be fetched is never replaced by a new one", async () => {
    const lane = await deletedLane();
    lane.drop();
    repo.git("worktree", "prune");
    repo.git("branch", "-q", "-D", "feat/s-pr-b");
    repo.git("remote", "set-url", "origin", join(repo.root, "missing.git"));
    const added = await acquire("main");
    expect(added).toMatchObject({ ok: true, value: { kind: "took-over", offline: expect.stringContaining("fetch") } });
    expect(headOf(lane.tree)).toBe(lane.published);
  });

  test("a folder that only lost its .git file is left alone and named", async () => {
    const lane = await deletedLane();
    lane.inTree("config", "core.bare", "false");
    writeFileSync(join(lane.tree, "unsaved.md"), "work");
    rmSync(join(lane.tree, ".git"));
    expect(await acquire("main")).toEqual({ ok: false, reason: expect.stringContaining(lane.tree) });
    expect(readFileSync(join(lane.tree, "unsaved.md"), "utf8")).toBe("work");
    expect(existsSync(lane.tree + "-2")).toBeFalse();
  });

  test("a folder already taken gets a numbered one", async () => {
    mkdirSync(join(root, "s-pr-b"), { recursive: true });
    const added = await acquire("main");
    expect(added.ok && added.value.path).toBe(join(root, "s-pr-b-2"));
  });
});

