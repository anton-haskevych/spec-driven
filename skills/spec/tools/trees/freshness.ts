import { fastForward, distanceFrom } from "../core/fast-forward";
import { gitAt, type Git } from "../core/git";
import { previewPaths } from "../core/preview-paths";
import type { Runner } from "../core/run";
import type { Pin } from "../publish/snapshot";

// How a folder's branch stands against the published one.
export type Freshness =
  | { kind: "current" }
  | { kind: "moved"; commits: number }
  | { kind: "behind"; commits: number; why: string; merge?: true }
  | { kind: "unknown"; why: string };

export interface OpenFolder {
  path: string;
  // Undefined: a rebase or a detached HEAD, where moving would leave the branch behind.
  branch?: string;
}

// `stay` names what keeps a folder where it is. It is asked right before the move, never before the fetch.
export function bringForward({ path, branch }: OpenFolder, published: Pin, stay: () => string | undefined, runner: Runner): Freshness {
  if (branch === undefined) return { kind: "unknown", why: "this folder is on no branch" };
  if (!published.ok) return published.absent ? { kind: "current" } : unread(branch, published.reason);
  const git = gitAt(path, runner);
  const open = git.out(["symbolic-ref", "--short", "-q", "HEAD"]);
  if (!open.ok || open.value !== branch) return { kind: "unknown", why: "this folder changed its branch meanwhile" };
  const standing = standingOf(git, "HEAD", published.value);
  if (standing.kind !== "behind" || standing.merge) return standing;
  const { commits } = standing;
  const keep = stay();
  if (keep) return { ...standing, why: keep };
  const moved = fastForward(git, published.value);
  if (moved.ok) return { kind: "moved", commits };
  return { ...standing, why: moved.inTheWay.length > 0 ? `files here are in the way (${previewPaths(moved.inTheWay)})` : moved.reason };
}

export function standingOf(git: Git, commit: string, published: string): Exclude<Freshness, { kind: "moved" }> {
  const distance = distanceFrom(git, commit, published);
  if (!distance.ok) return { kind: "unknown", why: distance.reason };
  const { ahead, behind } = distance.value;
  if (behind === 0) return { kind: "current" };
  return ahead === 0 ? { kind: "behind", commits: behind, why: "" } : { kind: "behind", commits: behind, why: `it also has ${commitCount(ahead)} of its own`, merge: true };
}

export function unread(branch: string, reason: string): Freshness {
  return { kind: "unknown", why: `origin/${branch} could not be read (${reason}). Newer commits may be missing here` };
}

export const NOT_UP_TO_DATE = "Not up to date:";
export const NOT_CHECKED = "Not checked for newer commits:";

export function freshnessLine(freshness: Freshness | undefined, branch: string): string | undefined {
  if (freshness?.kind === "unknown") return `${NOT_CHECKED} ${freshness.why}.`;
  if (freshness?.kind !== "behind") return undefined;
  const { commits, why, merge } = freshness;
  const next = merge ? `Merge origin/${branch} here before you change anything.` : "The folder was left alone.";
  return `${NOT_UP_TO_DATE} ${commitCount(commits)} on origin/${branch} ${commits === 1 ? "is" : "are"} missing here, because ${why}. ${next}`;
}

export function commitCount(n: number): string {
  return `${n} ${n === 1 ? "commit" : "commits"}`;
}
