import { counted } from "../core/counted";
import { distanceFrom, fastForward, type FastForward } from "../core/fast-forward";
import type { Git } from "../core/git";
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
  // `inTheWay`: a person's own work keeps the folder where it is.
  | { kind: "refused"; branch: string; behind: number; reason: string; next?: string; inTheWay?: InTheWay };

export type InTheWay = { kind: "edits"; paths: string[] } | { kind: "commits" };

// Brings the default branch, checked out here, up to origin's. Spec-doc commits of its own are merged the way
// publish-docs merges: origin's tip is the first parent, so origin's first-parent history stays its own once
// this is pushed. The merge is built off the checkout and reached by a fast-forward, so a conflict or a local
// edit in the way leaves the checkout exactly as it was; a conflict names resolve-docs.
// Local commits whose content a squash merge already brought to main are left behind instead.
export function syncMain(git: Git, defaultBranch: string, pinned?: { tip: Result<string>; source: string }): MainSync {
  const head = git.out(["symbolic-ref", "--short", "-q", "HEAD"]);
  const branch = head.ok ? head.value : "";
  if (branch !== defaultBranch) return { kind: "not-default", branch: branch || "a detached HEAD" };

  const refuse = (reason: string, behind = 0, next?: string, inTheWay?: InTheWay): MainSync =>
    ({ kind: "refused", branch, behind, reason, ...(next ? { next } : {}), ...(inTheWay && { inTheWay }) });
  const tip = pinned?.tip ?? pinDefault(git, defaultBranch, NETWORK);
  if (!tip.ok) return refuse(`can't reach origin (${tip.reason})`);
  const source = pinned?.source ?? "HEAD";
  const distance = distanceFrom(git, source, tip.value);
  if (!distance.ok) return refuse(distance.reason);
  const { ahead, behind } = distance.value;
  if (behind === 0) return { kind: "up-to-date", branch };

  const way = wayTo(git, { branch: defaultBranch, tip: tip.value, source, ahead });
  if (!way.ok) return refuse(way.reason, behind, way.next, { kind: "commits" });
  const { target, kind } = way.value;

  if (pinned) {
    const current = git.out(["rev-parse", "HEAD"]);
    if (!current.ok || current.value !== source) return refuse("checkout changed");
  }
  const moved = fastForward(git, target);
  if (!moved.ok) return refuse(whyNotMoved(moved), behind, undefined, moved.inTheWay.length > 0 ? { kind: "edits", paths: moved.inTheWay } : undefined);
  const arrived = kind === "left behind" ? withoutThem(git, branch, tip.value, target) : target;
  return { kind: "updated", branch, commits: behind, merged: kind === "merged", ...(pinned && { target: arrived }) };
}

// `left behind`: main has the content of the local commits already, so the branch ends exactly at main.
interface Way {
  target: string;
  kind: "forward" | "merged" | "left behind";
}

function wayTo(git: Git, { branch, tip, source, ahead }: { branch: string; tip: string; source: string; ahead: number }): Result<Way> & { next?: string } {
  if (ahead === 0) return { ok: true, value: { target: tip, kind: "forward" } };
  if (contentIsIn(git, tip, source)) {
    const bridge = bridgeCommit(git, tip, source);
    return bridge.ok ? { ok: true, value: { target: bridge.value, kind: "left behind" } } : bridge;
  }
  const code = codeOnDefaultBranch(git, branch, `${tip}..${source}`);
  if (code) return { ok: false, reason: code };
  const merge = mergeCommit(git, tip, branch, source);
  return merge.ok ? { ok: true, value: { target: merge.value, kind: "merged" } } : merge;
}

export function syncLine(sync: MainSync): string | undefined {
  switch (sync.kind) {
    case "not-default":
      return undefined;
    case "up-to-date":
      return `Synced: ${sync.branch} already matches origin`;
    case "updated":
      return `Synced: ${sync.branch} ${sync.merged ? "merged with" : "fast-forwarded to"} origin/${sync.branch} (+${counted(sync.commits, "commit")})`;
    case "refused":
      return `sync-main: ${sync.reason} — ${sync.branch} left as it was${sync.behind > 0 ? `, ${counted(sync.behind, "commit")} behind origin; spec files here may be stale` : ""}${sync.next ? ` — ${sync.next}` : ""}`;
  }
}

// How far back a squash merge is looked for.
const NEW_COMMITS_READ = 50;

// A squash merge brings the content of local commits to main as one other commit. The newest main alone doesn't show it
// once somebody edits the same lines again, so each new commit is asked: does adding ours change nothing?
function contentIsIn(git: Git, tip: string, source: string): boolean {
  const listed = git.out(["rev-list", "--first-parent", `--max-count=${NEW_COMMITS_READ}`, "--format=%T", "--no-commit-header", `${source}..${tip}`]);
  const commits = git.out(["rev-list", "--first-parent", `--max-count=${NEW_COMMITS_READ}`, `${source}..${tip}`]);
  if (!listed.ok || !commits.ok) return false;
  const trees = listed.value.split("\n");
  return commits.value.split("\n").some((commit, index) => {
    const merged = commit ? mergeTree(git, commit, source) : undefined;
    return merged?.kind === "clean" && merged.tree === trees[index];
  });
}

// Main's own files with both histories as parents, so a fast-forward can reach it.
function bridgeCommit(git: Git, tip: string, source: string): Result<string> {
  return git.out(["commit-tree", `${tip}^{tree}`, "-p", tip, "-p", source, "-m", "main has these commits"]);
}

// From the bridge to main. The files are the same, so only the branch moves. Git refuses when somebody committed
// meanwhile. Then the bridge stays and the next sync goes on from there.
function withoutThem(git: Git, branch: string, tip: string, bridge: string): string {
  return git.out(["update-ref", "-m", "spec-driven: main has these commits", `refs/heads/${branch}`, tip, bridge]).ok ? tip : bridge;
}

function mergeCommit(git: Git, tip: string, branch: string, source: string): Result<string> & { next?: string } {
  const merged = mergeTree(git, tip, source);
  if (merged.kind === "conflict") return { ok: false, reason: `origin changed the same lines in ${previewPaths(merged.paths)}`, next: RESOLVE_DOCS_STEP };
  if (merged.kind === "failed") return { ok: false, reason: merged.reason };
  return git.out(["commit-tree", merged.tree, "-p", tip, "-p", source, "-m", `docs(spec): sync ${branch} with origin`]);
}

function whyNotMoved({ inTheWay, reason }: Extract<FastForward, { ok: false }>): string {
  return inTheWay.length > 0 ? `local edits are in the way (${previewPaths(inTheWay)}); commit or stash them, then run sync-main` : reason;
}
