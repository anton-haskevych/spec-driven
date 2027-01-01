import { counted } from "../core/counted";
import { distanceFrom, fastForward, resetTo } from "../core/fast-forward";
import { gitAt, type Git } from "../core/git";
import { originTip } from "../core/local-commits";
import { previewPaths } from "../core/preview-paths";
import type { Runner } from "../core/run";
import type { Pin } from "../publish/snapshot";

// How a folder's branch stands against the published one.
export type Freshness =
  | { kind: "current" }
  | { kind: "moved"; commits: number }
  | { kind: "behind"; commits: number; why: string; merge?: true; base?: string }
  | { kind: "unknown"; why: string }
  // Its PR is merged (trees/restart-merged.ts). `later`: the commits that came after the merge.
  | { kind: "restarted"; pull: number; main: string; later: number }
  | { kind: "merge-missing"; pull: number; why: string; next: string };

// What keeps a folder where it is. "own work": the session that asks works here itself.
export interface Stay { kind: "own work" | "edits" | "others"; why: string }

export interface OpenFolder {
  path: string;
  // Undefined: a rebase or a detached HEAD, where moving would leave the branch behind.
  branch?: string;
}

export interface PinnedBranch {
  branch: string;
  tip: Pin;
}

// `stay` names what keeps a folder where it is. It is asked right before the move, never before the fetch.
export function bringForward(folder: OpenFolder, published: Pin, stay: () => Stay | undefined, runner: Runner): Freshness {
  if (folder.branch === undefined) return ON_NO_BRANCH;
  if (!published.ok) return published.absent ? { kind: "current" } : unread(folder.branch, published.reason);
  return advance({ ...folder, branch: folder.branch }, published.value, stay, runner);
}

// A folder with nothing of its own goes to the newest commit of its base, also when that isn't ahead of it: a shared branch
// is squashed when it merges. What was published stays, because others may have it.
export function followBase(folder: OpenFolder, base: PinnedBranch, published: Pin, stay: () => Stay | undefined, runner: Runner): Freshness {
  if (folder.branch === undefined) return ON_NO_BRANCH;
  if (!base.tip.ok) return unread(base.branch, base.tip.reason);
  const { branch } = folder, isUnpublished = !published.ok && published.absent === true;
  const freshness = advance({ ...folder, branch }, base.tip.value, stay, runner, (git) => isUnpublished && hasNoOwnCommit(git, branch));
  return freshness.kind === "behind" ? { ...freshness, base: base.branch } : freshness;
}

const ON_NO_BRANCH: Freshness = { kind: "unknown", why: "this folder is on no branch" };

export function advance({ path, branch }: Required<OpenFolder>, target: string, stay: () => Stay | undefined, runner: Runner, mayReset: (git: Git) => boolean = () => false): Freshness {
  const git = gitAt(path, runner);
  const open = git.out(["symbolic-ref", "--short", "-q", "HEAD"]);
  if (!open.ok || open.value !== branch) return { kind: "unknown", why: "this folder changed its branch meanwhile" };
  const standing = standingOf(git, "HEAD", target);
  if (standing.kind !== "behind") return standing;
  const { commits, merge } = standing;
  if (merge && !mayReset(git)) return standing;
  const left = (why: string): Freshness => ({ kind: "behind", commits, why });
  const keep = stay();
  if (keep) return left(keep.why);
  const moved = merge ? resetTo(git, branch, target) : fastForward(git, target);
  if (moved.ok) return { kind: "moved", commits };
  return left(moved.inTheWay.length > 0 ? `files here are in the way (${previewPaths(moved.inTheWay)})` : moved.reason);
}

// All that ever happened to the branch is that it was cut and moved along. Its own log says so also when the branch it was
// cut from is gone. No log, or anything else in it, counts as work. So does a branch that origin had once: the commits may
// be somebody's, and nowhere else by now.
function hasNoOwnCommit(git: Git, branch: string): boolean {
  if (originTip(git, branch).ok) return false;
  const log = git.run(["reflog", "show", "--format=%gs", `refs/heads/${branch}`, "--"]);
  const entries = log.stdout.split("\n").slice(0, -1);
  return log.code === 0 && entries.length > 0 && entries.every((entry) => CUT_OR_MOVED.test(entry));
}

// Placing names whole commits. A branch name or HEAD there is somebody's own doing, or a branch taken over from origin.
const CUT_OR_MOVED = /^branch: (Created from|Reset to) [0-9a-f]{40,64}$|^merge [0-9a-f]{40,64}: Fast-forward$/;

export function standingOf(git: Git, commit: string, published: string): Extract<Freshness, { kind: "current" | "behind" | "unknown" }> {
  const distance = distanceFrom(git, commit, published);
  if (!distance.ok) return { kind: "unknown", why: distance.reason };
  const { ahead, behind } = distance.value;
  if (behind === 0) return { kind: "current" };
  return ahead === 0 ? { kind: "behind", commits: behind, why: "" } : { kind: "behind", commits: behind, why: `it also has ${counted(ahead, "commit")} of its own`, merge: true };
}

export function unread(branch: string, reason: string): Freshness {
  return { kind: "unknown", why: `origin/${branch} could not be read (${reason}). Newer commits may be missing here` };
}

export const NOT_UP_TO_DATE = "Not up to date:";
export const NOT_CHECKED = "Not checked for newer commits:";

export function freshnessLine(freshness: Freshness | undefined, branch: string): string | undefined {
  switch (freshness?.kind) {
    case "unknown": return `${NOT_CHECKED} ${freshness.why}.`;
    case "merge-missing": return `${NOT_UP_TO_DATE} PR #${freshness.pull} is merged, and ${freshness.why}. ${freshness.next}`;
    case "behind": {
      const { commits, why, merge, base = branch } = freshness;
      const next = merge ? `Merge origin/${base} here before you change anything.` : "The folder was left alone.";
      return `${NOT_UP_TO_DATE} ${counted(commits, "commit")} on origin/${base} ${commits === 1 ? "is" : "are"} missing here, because ${why}. ${next}`;
    }
    case undefined: case "current": case "moved": case "restarted": return undefined;
  }
}
