import { gitFailureReason, type Git } from "../core/git";
import { mergeTree } from "../core/merge-tree";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import { previewPaths } from "../core/preview-paths";
import { codeOnDefaultBranch } from "./push";
import { RESOLVE_DOCS_STEP } from "./render";
import { pinDefault } from "./snapshot";

export type MainSync =
  | { kind: "not-default"; branch: string }
  | { kind: "up-to-date"; branch: string }
  | { kind: "updated"; branch: string; commits: number; merged: boolean; target?: string }
  | { kind: "refused"; branch: string; behind: number; reason: string; next?: string };

// Brings the default branch, checked out here, up to origin's. Spec-doc commits of its own are merged the way
// publish-docs merges: origin's tip is the first parent, so origin's first-parent history stays its own once
// this is pushed. The merge is built off the checkout and reached by a fast-forward, so a conflict or a local
// edit in the way leaves the checkout exactly as it was; a conflict names resolve-docs. --no-autostash: with merge.autoStash set, git would
// "succeed" and leave conflict markers in the user's files.
export function syncMain(git: Git, defaultBranch: string, pinned?: { tip: Result<string>; source: string }): MainSync {
  const head = git.out(["symbolic-ref", "--short", "-q", "HEAD"]);
  const branch = head.ok ? head.value : "";
  if (branch !== defaultBranch) return { kind: "not-default", branch: branch || "a detached HEAD" };

  const refuse = (reason: string, behind = 0, next?: string): MainSync => ({ kind: "refused", branch, behind, reason, ...(next ? { next } : {}) });
  const tip = pinned?.tip ?? pinDefault(git, defaultBranch, NETWORK);
  if (!tip.ok) return refuse(`can't reach origin (${tip.reason})`);
  const source = pinned?.source ?? "HEAD";
  const behind = count(git, `${source}..${tip.value}`);
  const ahead = count(git, `${tip.value}..${source}`);
  if (!behind.ok) return refuse(behind.reason);
  if (!ahead.ok) return refuse(ahead.reason, behind.value);
  if (behind.value === 0) return { kind: "up-to-date", branch };

  const code = ahead.value > 0 ? codeOnDefaultBranch(git, defaultBranch, `${tip.value}..${source}`) : undefined;
  if (code) return refuse(code, behind.value);
  const target: Result<string> & { next?: string } = ahead.value === 0 ? { ok: true, value: tip.value } : mergeCommit(git, tip.value, defaultBranch, source);
  if (!target.ok) return refuse(target.reason, behind.value, target.next);

  if (pinned) {
    const current = git.out(["rev-parse", "HEAD"]);
    if (!current.ok || current.value !== source) return refuse("checkout changed");
  }
  const moved = git.run(["merge", "-q", "--ff-only", "--no-autostash", target.value]);
  if (moved.code !== 0) return refuse(inTheWay(`${moved.stdout}\n${moved.stderr}`), behind.value);
  return { kind: "updated", branch, commits: behind.value, merged: ahead.value > 0, ...(pinned && { target: target.value }) };
}

export function syncLine(sync: MainSync): string | undefined {
  switch (sync.kind) {
    case "not-default":
      return undefined;
    case "up-to-date":
      return `Synced: ${sync.branch} already matches origin`;
    case "updated":
      return `Synced: ${sync.branch} ${sync.merged ? "merged with" : "fast-forwarded to"} origin/${sync.branch} (+${commits(sync.commits)})`;
    case "refused":
      return `sync-main: ${sync.reason} — ${sync.branch} left as it was${sync.behind > 0 ? `, ${commits(sync.behind)} behind origin; spec files here may be stale` : ""}${sync.next ? ` — ${sync.next}` : ""}`;
  }
}

function mergeCommit(git: Git, tip: string, branch: string, source: string): Result<string> & { next?: string } {
  const merged = mergeTree(git, tip, source);
  if (merged.kind === "conflict") return { ok: false, reason: `origin changed the same lines in ${previewPaths(merged.paths)}`, next: RESOLVE_DOCS_STEP };
  if (merged.kind === "failed") return { ok: false, reason: merged.reason };
  return git.out(["commit-tree", merged.tree, "-p", tip, "-p", source, "-m", `docs(spec): sync ${branch} with origin`]);
}

function inTheWay(output: string): string {
  const paths = output.split("\n").filter((line) => line.startsWith("\t")).map((line) => line.trim());
  if (paths.length > 0) return `local edits are in the way (${previewPaths(paths)}); commit or stash them, then run sync-main`;
  return `git merge failed: ${gitFailureReason(output) || "unknown error"}`;
}

function commits(n: number): string {
  return `${n} commit${n === 1 ? "" : "s"}`;
}

function count(git: Git, range: string): Result<number> {
  const counted = git.out(["rev-list", "--count", range]);
  return counted.ok ? { ok: true, value: Number(counted.value) } : counted;
}
