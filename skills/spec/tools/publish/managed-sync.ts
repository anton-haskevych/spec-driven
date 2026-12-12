import { lstatSync } from "node:fs";
import { join } from "node:path";
import { validClaimSha } from "../claims/remote-documents";
import type { Git } from "../core/git";
import { mergeTreeOutcome } from "../core/merge-tree";
import type { Result } from "../core/result";
import { isSpecDocPath } from "../core/spec-folders";
import { parseSettings, SETTINGS_FILE } from "../playbook/settings";
import { verifiedIndexForRemoval } from "../trees/uncommitted";
import type { HandoffRequest } from "./managed-handoff";

export type SyncRequest = HandoffRequest & { docs: "main"; main: string; note: string };

const IN_PROGRESS = ["rebase-apply", "rebase-merge", "BISECT_START", "BISECT_LOG", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "sequencer"];

export function syncCheckout(git: Git, dir: string, request: SyncRequest): boolean {
  const ref = "refs/heads/" + request.expected.local?.claim.branch;
  const head = git.out(["rev-parse", "--verify", "HEAD"]);
  const branch = git.out(["symbolic-ref", "--no-recurse", "-q", "HEAD"]);
  const root = git.out(["rev-parse", "--show-toplevel"]);
  const metadata = git.out(["rev-parse", "--absolute-git-dir"]);
  const status = git.run(["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false",
    "status", "--porcelain", "-z", "--untracked-files=normal", "--ignore-submodules=none"]);
  return root.ok && root.value === dir && head.ok && head.value === request.head && branch.ok && branch.value === ref &&
    metadata.ok && !IN_PROGRESS.some((file) => lstatSync(join(metadata.value, file), { throwIfNoEntry: false })) &&
    git.run(["symbolic-ref", "-q", ref]).code === 1 && verifiedIndexForRemoval(git) &&
    status.code === 0 && !status.stdout && !status.stderr;
}

function sameDocs(git: Git, request: SyncRequest, specDir: string): boolean {
  const { main, head } = request;
  const policy = git.out(["--no-replace-objects", "show", main + ":" + SETTINGS_FILE]);
  if (!policy.ok) return false;
  const { settings, problems } = parseSettings(policy.value);
  if (problems.length || settings.docs !== "main" || (request.plan.kind === "joined" && !settings.board.record)) return false;
  const base = git.out(["--no-replace-objects", "merge-base", "--all", head, main]);
  if (!base.ok || !validClaimSha(base.value)) return false;
  const diff = ["--no-replace-objects", "--literal-pathspecs", "diff", "--quiet", "--no-ext-diff", "--ignore-submodules=none"];
  return git.run([...diff, main, head, "--", specDir, SETTINGS_FILE]).code === 0 &&
    git.run([...diff, base.value, main, "--", specDir]).code === 1;
}

function scopedHistory(git: Git, request: SyncRequest, specDir: string): boolean {
  const { main, head } = request;
  const scoped = (range: string, incoming: boolean) => {
    const log = git.run(["--no-replace-objects", "log", "--root", "--diff-merges=separate",
      "--no-renames", "--format=", "--name-only", "-z", "--ignore-submodules=none", range]);
    return !log.code && !log.stderr && log.stdout.split("\0").every((path) =>
      !path || path.startsWith(specDir) || (!incoming && !isSpecDocPath(path)));
  };
  return scoped(head + ".." + main, true) && scoped(main + ".." + head, false);
}

export function prepareSync(git: Git, request: SyncRequest, specDir: string): Result<string> {
  const { main, head, spec } = request;
  if (!sameDocs(git, request, specDir) || !scopedHistory(git, request, specDir))
    return { ok: false, reason: "sync requires identical published spec docs and scoped history" };
  const merged = mergeTreeOutcome(git.run(["--no-replace-objects", "merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", head, main]));
  const tree = git.out(["--no-replace-objects", "rev-parse", "--verify", head + "^{tree}"]);
  if (merged.kind !== "clean" || !tree.ok || !validClaimSha(tree.value) || merged.tree !== tree.value)
    return { ok: false, reason: "sync would change the feature tree or require conflict resolution" };
  return git.out(["--no-replace-objects", "commit-tree", tree.value, "-p", head, "-p", main, "-m", "docs(spec): sync published " + spec]);
}
