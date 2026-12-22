import { pausedPlacement } from "./crew-parallel-git";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { RECORD_REF } from "../record/layout";
import { sessionKey } from "../runtime/identity";
import { addTree } from "../trees/acquire";
import { managedPlace, managedPrune, verifyManagedReuse } from "../trees/managed-effects";
import type { ManagedTarget } from "../trees/managed-state";
import { withWorkspaceLease } from "../workspaces/coordination";
import { freshWorkspaceChecks } from "./fresh-workspace-checks";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { managedPathChecks } from "./managed-path-checks";
import { afterClaimListing, branchChange, lateChange, managedFixture, managedTreeDeps, type ChangeObservation } from "./managed-tree-fixture";
import { claimant, otherCodexSource, runtimeSession } from "./runtime-claim-factories";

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
    expect(await acquire("main")).toEqual({ ok: true, value: { kind: "reused-branch", path: lane.tree, diverged: true } });
    expect(headOf(lane.tree)).toBe(local);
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

describe("managed placement and cleanup", () => {
  let repo: TestRepo;
  let target: ManagedTarget;
  let project: string;
  let linked: WorkingCopy;
  const other = { source: otherCodexSource, id: claimant.id };
  const branch = "feat/alpha";

  let snapshot: ReturnType<typeof managedFixture>["snapshot"];

  beforeAll(() => {
    repo = repoWithOrigin("managed-trees-");
    ({ project, linked, target, snapshot } = managedFixture(repo, branch));
  });
  afterEach(() => snapshot.restore());
  afterAll(() => snapshot.cleanup());

  const deps = (change?: ChangeObservation, runner = isolatedRunner) => managedTreeDeps(project, repo.root, runner, change);
  freshWorkspaceChecks(() => ({ project, target, deps: deps() }));
  managedPathChecks(() => ({ repo, project, target, deps: deps() }));
  const prune = (inputs = deps()) => managedPrune(project, { ...target, evidence: "in origin/main" }, inputs);
  const reuse = (recordHead: string | null, inputs = deps()) => withWorkspaceLease(project, inputs.runner,
    (verifyLease) => verifyManagedReuse(project, { ...target, recordHead }, inputs, verifyLease));

  function preserved() {
    expect(existsSync(target.path)).toBeTrue();
    expect(repo.git("branch", "--list", branch)).toContain(branch);
  }

  test("reuse under the caller's lease returns the second verified observation and pins the record alongside claims", async () => {
    const recordHead = repo.git("rev-parse", "HEAD");
    repo.git("push", "-q", "origin", "HEAD:" + RECORD_REF, branch);
    const listings: string[][] = [];
    const runner: Runner = { run(argv, options) {
      if (argv.includes("ls-remote")) listings.push([...argv]);
      return isolatedRunner.run(argv, options);
    } };
    const result = await reuse(recordHead, deps(({ base }, read) => ({ base: { ...base, date: String(read) } }), runner));
    expect(result.ok && result.value.base.date).toBe("2");
    expect(listings.at(-1)).toEqual(expect.arrayContaining([RECORD_REF, "refs/spec-claims/*", "refs/heads/" + branch, "HEAD"]));
    preserved();
  });

  test("reuse distinguishes a verified absent record from an omitted or malformed pin", async () => {
    expect((await reuse(null)).ok).toBeTrue();
    expect((await reuse(target.head)).ok).toBeFalse();
    expect(await reuse("")).toEqual({ ok: false, reason: "invalid record head" });
    const request = { ...target, recordHead: null };
    Reflect.deleteProperty(request, "recordHead");
    const missing = await withWorkspaceLease(project, isolatedRunner, (lease) => verifyManagedReuse(project, request, deps(), lease));
    expect(missing).toEqual({ ok: false, reason: "invalid record head" });
    preserved();
  });

  test.each(["appears", "moves", "vanishes"])("reuse refuses a record that %s during refresh", async (event) => {
    const pin = event === "appears" ? null : repo.git("rev-parse", "HEAD");
    if (pin) repo.git("push", "-q", "origin", "HEAD:" + RECORD_REF);
    const changed = deps((_, read) => {
      if (read === 2) repo.git("push", "-q", "origin", (event === "vanishes" ? "" : branch) + ":" + RECORD_REF);
      return {};
    });
    expect(await reuse(pin, changed)).toMatchObject({ ok: false, reason: expect.stringContaining("record") });
    preserved();
  });

  test.each(["refs/spec-claims/alpha/1", "refs/heads/" + branch])("a late %s still blocks reuse with a matching record", async (ref) => {
    repo.git("push", "-q", "origin", "HEAD:" + RECORD_REF);
    const changed = deps((_, read) => {
      if (read === 2) repo.git("push", "-q", "origin", "HEAD:" + ref);
      return {};
    });
    expect((await reuse(repo.git("rev-parse", "HEAD"), changed)).ok).toBeFalse();
    preserved();
  });

  test.each(["writer-floor.json", "workspace.lock"])("reuse refuses a replaced %s after the remote check", async (file) => {
    const runner = afterClaimListing(isolatedRunner, () => repo.write(".git/spec-board/" + file, "replacement"));
    expect((await reuse(null, deps(undefined, runner))).ok).toBeFalse();
    preserved();
  });

  test("a current writer shares one exclusive lease for placement and cleanup across checkouts", async () => {
    const occupied = await withWorkspaceLease(linked.dir, isolatedRunner, async () => {
      expect((await managedPlace(project, { ...target, action: "reuse" }, deps())).ok).toBeFalse();
      return prune();
    });
    expect(occupied.ok).toBeFalse();
    preserved();
    expect(await managedPlace(project, { ...target, action: "reuse" }, deps())).toEqual({ ok: true, value: target.path });
    const unknown = deps(() => ({ startDirs: new Map() }));
    expect(await prune(unknown)).toMatchObject({ ok: false, reason: "session start directory unknown" });
    preserved();
    expect(await prune()).toEqual({ ok: true, value: { path: target.path, branch } });
    expect(repo.git("branch", "--list", branch)).toBe("");
    expect(existsSync(target.path)).toBeFalse();
    expect(await managedPlace(project, { ...target, action: "create" }, unknown)).toEqual({ ok: true, value: target.path });
    expect(linked.git("rev-parse", "HEAD")).toEqual(target.head);
  });

  test("a hidden linked checkout invalidates a filtered observation, including during creation", async () => {
    repo.addWorktree("hidden", "spec-driven/resolve-docs-hidden");
    expect(await prune()).toMatchObject({ ok: false, reason: expect.stringContaining("inventory") });
    preserved();
    const create = { ...target, branch: "feat/alpha-pr-b", path: target.path + "-pr-b", action: "create" } as const;
    expect(await managedPlace(project, create, deps())).toMatchObject({ ok: false, reason: expect.stringContaining("inventory") });
    expect(existsSync(create.path)).toBeFalse();
  });

  test.each(["start", "cwd"])("a late parked namesake under an aliased %s is protected", async (field) => {
    const alias = join(repo.root, "alias");
    symlinkSync(target.path, alias);
    const late = runtimeSession(other, { cwd: field === "cwd" ? alias : project, continuation: { ...other, id: "parked" } });
    const reader = deps(({ snapshot, startDirs }, count) => count === 1 ? {} : {
      snapshot: { ...snapshot, sessions: [...snapshot.sessions, late] },
      startDirs: new Map(startDirs).set(sessionKey(other), field === "start" ? alias : null),
    });
    expect(await prune(reader)).toMatchObject({ ok: false, reason: expect.stringContaining("session occupies") });
    expect((await managedPlace(project, { ...target, action: "reuse" }, reader)).ok).toBeFalse();
    preserved();
  });

  test("a new commit during observation keeps the clean checkout and advanced tip", async () => {
    const result = await prune(deps(() => { linked.commitAll("late commit"); return {}; }));
    expect(result.ok).toBeFalse();
    preserved();
    expect(linked.git("rev-parse", "HEAD")).not.toBe(target.head);
  });

  test("a new branch tip after the last read survives conditional deletion", async () => {
    repo.commitAll("late branch update");
    const newHead = repo.git("rev-parse", "HEAD");
    const runner: Runner = { run(argv, options) {
      if (argv[1] === "update-ref") repo.git("update-ref", "refs/heads/" + branch, newHead, target.head);
      return isolatedRunner.run(argv, options);
    } };
    expect(await prune(deps(undefined, runner))).toMatchObject({ ok: true, value: { protected: true } });
    expect(repo.git("rev-parse", "refs/heads/" + branch)).toBe(newHead);
  });

  test.each(["new-tree", "config", "rebase", "bisect", "symbolic-ref", "coverage", "hidden"])("branch deletion refuses late %s", async (event) => {
    const result = await prune(deps(branchChange(repo, target, event)));
    expect(result).toMatchObject({ ok: true, value: { protected: true, branchKept: expect.any(String) } });
    expect(existsSync(target.path)).toBeFalse();
    expect(repo.git("rev-parse", "refs/heads/" + branch)).toBe(target.head);
  });

  test.each(["dirty", "lease", "origin", "claim"])("late %s invalidates cleanup", async (event) => {
    expect((await prune(deps(lateChange(repo, target, linked, event)))).ok).toBeFalse();
    preserved();
  });

  test.each([1, 2])("a writer changed after origin check %i cannot remove a tree or delete a branch", async (step) => {
    const runner = afterClaimListing(isolatedRunner, (n) => { if (n === step) repo.write(".git/spec-board/writer-floor.json", "{}"); });
    const result = await prune(deps(undefined, runner));
    if (step === 1) expect(result).toEqual({ ok: false, reason: "writer changed" });
    else expect(result).toMatchObject({ ok: true, value: { protected: true, branchKept: "writer changed" } });
    expect(existsSync(target.path)).toBe(step === 1);
    expect(repo.git("rev-parse", "refs/heads/" + branch)).toBe(target.head);
  });

  test("stale lease generation during the placement read prevents creation", async () => {
    const create = { ...target, branch: "feat/alpha-pr-b", path: target.path + "-pr-b", action: "create" } as const;
    const stale = deps(() => { repo.write(".git/spec-board/workspace.lock", "replacement"); return {}; });
    expect((await managedPlace(project, create, stale)).ok).toBeFalse();
    expect(existsSync(create.path)).toBeFalse();
    expect(repo.git("branch", "--list", create.branch)).toBe("");
  });

  test("a malformed placement request cannot dispatch cleanup or escape the root", async () => {
    const request = { ...target, action: "reuse" } as const;
    Reflect.set(request, "action", "remove");
    expect((await managedPlace(project, request, deps())).ok).toBeFalse();
    for (const suffix of ["/..", "/.", "/../sibling"]) {
      const invalid = { ...target, path: target.path + suffix, action: "create" } as const;
      expect(await managedPlace(project, invalid, deps())).toMatchObject({ ok: false, reason: "invalid workspace path" });
    }
    preserved();
  });

  test.each(["--skip-worktree", "--assume-unchanged", "ignored"])("cleanup preserves edits hidden by %s", async (mode) => {
    const file = mode === "ignored" ? "local.env" : "tracked";
    if (mode !== "ignored") linked.git("update-index", mode, file);
    linked.write(file, "local work");
    expect(linked.git("status", "--porcelain")).toBe("");
    expect((await prune()).ok).toBeFalse();
    expect(readFileSync(join(target.path, file), "utf8")).toBe("local work");
    preserved();
  });

  test("origin changed during the last claim read keeps the checkout", async () => {
    const runner = afterClaimListing(isolatedRunner, () => repo.git("remote", "set-url", "origin", join(repo.root, "missing.git")));
    expect((await prune(deps(undefined, runner))).ok).toBeFalse();
    preserved();
  });

  test("a same-tip symbolic branch substituted during the last claim read survives", async () => {
    const runner = afterClaimListing(isolatedRunner, (listing) => {
      if (listing !== 2) return;
      repo.git("branch", "backup", target.head);
      repo.git("symbolic-ref", "refs/heads/" + branch, "refs/heads/backup");
    });
    expect(await prune(deps(undefined, runner))).toMatchObject({ ok: true, value: { protected: true } });
    expect(repo.git("symbolic-ref", "refs/heads/" + branch)).toBe("refs/heads/backup");
  });

  test.each(["ls-remote", "merge-base"])("a new origin claim during %s invalidates the original evidence", async (command) => {
    const runner: Runner = { run(argv, options) {
      const result = isolatedRunner.run(argv, options);
      if (argv.includes(command) && !argv.includes("refs/spec-claims/*")) repo.git("push", "-q", "origin", "HEAD:refs/spec-claims/alpha/1");
      return result;
    } };
    expect(await prune(deps(undefined, runner))).toMatchObject({ ok: false, reason: expect.stringContaining("origin claims changed") });
    preserved();
  });
});
