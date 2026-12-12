import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { sessionKey } from "../runtime/identity";
import type { ManagedTarget, ManagedTreeDeps, ManagedTreeObservation } from "../trees/managed-state";
import { loadWorkspaces } from "../workspaces/list";
import { phaseState } from "./factories";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { claimDocument, claimant, otherCodexSource, runtimeSession } from "./runtime-claim-factories";

const sources = [claimant.source, otherCodexSource];
const floor = ".git/spec-board/writer-floor.json";
const generation = JSON.stringify({ generation: "fixture" });

export function managedFixture(repo: TestRepo, branch: string) {
  const project = realpathSync(repo.dir);
  const root = join(realpathSync(repo.root), "trees");
  mkdirSync(root);
  repo.write(floor, generation);
  repo.write(".git/spec-driven/local.md", "---\nworktrees:\n  root: " + JSON.stringify(root) + "\n---\n");
  const linked = repo.addWorktree("trees/alpha", branch);
  linked.write("tracked", "published");
  linked.write(".gitignore", "local.env\n");
  linked.commitAll("work");
  linked.git("push", "-q", "origin", "HEAD:main");
  const head = linked.git("rev-parse", "HEAD");
  const target = { branch, head, path: realpathSync(linked.dir), base: { branch: "main", url: repo.origin, head } };
  return { project, linked, target, snapshot: snapshotFixture(repo) };
}

export function branchChange(repo: TestRepo, target: ManagedTarget, event: string): ChangeObservation {
  const { branch } = target;
  return (plan, read) => {
    if (read !== 3) return {};
    if (event === "new-tree") repo.git("worktree", "add", "-q", join(repo.root, "other"), branch);
    if (event === "config") repo.git("config", "branch." + branch + ".description", "keep me");
    if (event === "rebase") repo.write(".git/rebase-merge/head-name", "refs/heads/" + branch);
    if (event === "bisect") repo.write(".git/BISECT_START", branch);
    if (event === "hidden") repo.addWorktree("hidden", "spec-driven/resolve-docs-tmp");
    if (event === "coverage") return { snapshot: { ...plan.snapshot, coverage: [] } };
    if (event === "symbolic-ref") {
      repo.git("branch", "backup", target.head);
      repo.git("symbolic-ref", "refs/heads/" + branch, "refs/heads/backup");
    }
    return {};
  };
}

export function lateChange(repo: TestRepo, target: ManagedTarget, linked: WorkingCopy, event: string): ChangeObservation {
  return () => {
    if (event === "dirty") linked.write("untracked", "keep");
    if (event === "lease") repo.write(".git/spec-board/workspace.lock", "replacement");
    if (event === "origin") repo.git("push", "--force", "-q", "origin", "main");
    if (event === "claim") {
      const local = claimDocument({ workspace: target.path });
      repo.write(".git/spec-board/claims/alpha#1.json", JSON.stringify(local.record));
    }
    return {};
  };
}

export function afterClaimListing(runner: Runner, effect: (listing: number) => void): Runner {
  let count = 0;
  return { run(argv, options) {
    const result = runner.run(argv, options);
    if (argv.includes("refs/spec-claims/*")) effect(++count);
    return result;
  } };
}

export function snapshotFixture(repo: { root: string; cleanup(): void }) {
  const snapshot = mkdtempSync(join(tmpdir(), "managed-tree-backup-"));
  cpSync(repo.root, snapshot, { recursive: true });
  return {
    restore() {
      repo.cleanup();
      cpSync(snapshot, repo.root, { recursive: true });
    },
    cleanup() {
      repo.cleanup();
      rmSync(snapshot, { recursive: true, force: true });
    },
  };
}

function observation(project: string, runner: Runner): ManagedTreeObservation {
  const git = gitAt(project, runner);
  const loaded = loadWorkspaces(git);
  if (!loaded.ok) throw Error(loaded.reason);
  const tip = git.out(["rev-parse", "refs/remotes/origin/main"]);
  if (!tip.ok) throw Error(tip.reason);
  return {
    currentPath: project, base: { branch: "main", sha: tip.value, date: "now", fetch: { ok: true, value: undefined } },
    documents: [], remoteDocuments: [], remote: [], local: [], worktrees: loaded.value,
    snapshot: { sessions: [runtimeSession(claimant, { cwd: project })], coverage: sources.map((source) => ({ source, state: "complete" })) },
    startDirs: new Map([[sessionKey(claimant), project]]),
    baseStates: new Map([["alpha", { spec: { name: "alpha", dir: project }, hasProgress: true, phases: [phaseState()], inFlight: [] }]]),
  };
}

export type ChangeObservation = (plan: ManagedTreeObservation, read: number) => Partial<ManagedTreeObservation>;

export function managedTreeDeps(project: string, home: string, runner: Runner, change?: ChangeObservation): ManagedTreeDeps {
  let count = 0;
  return {
    runner, home, own: claimant, sources,
    verifyWriter(verifyLease) {
      if (readFileSync(join(project, floor), "utf8") !== generation) return { ok: false, reason: "writer changed" };
      return verifyLease();
    },
    async read() {
      const plan = observation(project, runner);
      return { ok: true, value: { ...plan, ...change?.(plan, ++count) } };
    },
    async refreshSessions() {
      const { snapshot, startDirs } = observation(project, runner);
      return { ok: true, value: { snapshot, startDirs } };
    },
  };
}
