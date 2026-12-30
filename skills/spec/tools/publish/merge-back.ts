import { uncommitted } from "../workspaces/changes";
import type { Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import { isJournalPath } from "../core/spec-folders";
import { conflictedPaths } from "../core/git-status";
import { leasePush, NETWORK } from "../core/remote-push";
import type { Publication } from "./publish";
import { pinDefault } from "./snapshot";
import { containsCommit } from "./save-send";
import { countCommits, pushBranch, SAVE, type PushGate } from "./push";
import type { PushWatch } from "./push-watch";

export interface LaneRef {
  spec: string;
  branch: string;
  specBranch: string;
  defaultBranch: string;
}

export type LaneMerge =
  | { kind: "refused"; reason: string }
  | { kind: "conflict"; with: string; paths: string[] }
  | { kind: "merged"; specBranch: number; main: number };

export type LanePush =
  | { kind: "refused"; reason: string }
  | { kind: "moved" }
  // Saved under the lane's own name. The shared branch takes nothing now.
  | { kind: "held"; reason: string; unread?: true }
  | { kind: "pushed"; commits: number; docs?: Publication; unsaved?: string };

// The spec branch first, then main: main reaches the spec branch only through a lane, gated in its tree
// (ledger: decision-main-reaches-the-spec-branch-through-lanes).
export function mergeLane(git: Git, lane: LaneRef): LaneMerge {
  const blocked = notReady(git);
  if (blocked) return { kind: "refused", reason: blocked };
  const fetched = networkGit(git).out(["fetch", "-q", "origin", lane.specBranch, lane.defaultBranch], NETWORK);
  if (!fetched.ok) return { kind: "refused", reason: `fetching ${lane.specBranch} and ${lane.defaultBranch} failed (${fetched.reason})` };
  const counts: number[] = [];
  for (const name of [lane.specBranch, lane.defaultBranch]) {
    const merged = mergeIn(git, name);
    if (typeof merged !== "number") return merged;
    counts.push(merged);
  }
  return { kind: "merged", specBranch: counts[0] ?? 0, main: counts[1] ?? 0 };
}

const refused = (reason: string) => ({ kind: "refused", reason } as const);

export function pushLane(git: Git, lane: LaneRef, gate: PushGate, publish?: (source: string) => Publication, watch?: PushWatch): LanePush {
  const blocked = notReady(git);
  if (blocked) return refused(blocked);
  const tip = pinDefault(git, lane.specBranch), head = git.out(["rev-parse", "HEAD"]);
  if (!tip.ok) return refused(tip.reason);
  if (!head.ok) return refused(head.reason);
  const landed = saveLane(git, lane, tip.value, head.value, gate, watch);
  if (landed.kind !== "pushed" || !publish) return landed;
  const docs = publish(head.value);
  if (!docs.ok || docs.value.kind !== "published") return { ...landed, docs };
  if (!docs.value.snapshotMerged.ok) return { ...landed, docs, unsaved: docs.value.snapshotMerged.reason };
  const snapshot = git.out(["rev-parse", "HEAD"]);
  if (!snapshot.ok) return { ...landed, docs, unsaved: snapshot.reason };
  const current = pinDefault(git, lane.specBranch);
  const saved = current.ok ? saveLane(git, lane, current.value, snapshot.value, gate, watch) : refused(current.reason);
  if (saved.kind === "pushed") return { ...landed, docs };
  return { ...landed, docs, unsaved: saved.kind === "moved" ? saveOwnBranch(git, lane, snapshot.value, gate) ?? lane.specBranch + " moved" : saved.reason };
}

function confirmed(git: Git, branch: string, head: string) {
  const tip = pinDefault(git, branch);
  return tip.ok && containsCommit(git, tip.value, head);
}

function saveLane(git: Git, lane: LaneRef, from: string, head: string, gate: PushGate, watch?: PushWatch): LanePush {
  const count = countCommits(git, [from + ".." + head]);
  if (!count.ok) return refused(count.reason);
  const commits = count.value;
  if (!commits && !containsCommit(git, from, head)) return refused("cannot confirm the shared branch contains the lane");
  if (commits && !containsCommit(git, head, from)) return { kind: "moved" };
  const problem = saveOwnBranch(git, lane, head, gate);
  if (problem) return refused(problem);
  if (!commits) return { kind: "pushed", commits };
  const hold = gate(lane.specBranch, head);
  if (hold) return { kind: "held", reason: hold.reason, ...(hold.unread && { unread: hold.unread }) };
  const ref = "refs/heads/" + lane.specBranch;
  watch?.before(from, head);
  const landed = leasePush(git, ref, from, head + ":" + ref);
  if (landed.kind === "pushed" || confirmed(git, lane.specBranch, head)) return { kind: "pushed", commits };
  if (landed.kind === "offline") return refused(landed.reason);
  watch?.refused(from, head);
  if (landed.kind === "failed") return refused(landed.reason);
  return { kind: "moved" };
}

function saveOwnBranch(git: Git, lane: LaneRef, head: string, gate: PushGate): string | undefined {
  const own = pinDefault(git, lane.branch);
  if (!own.ok && !own.absent) return own.reason;
  if (own.ok && containsCommit(git, own.value, head)) return;
  if (own.ok && !containsCommit(git, head, own.value)) return lane.branch + " diverged";
  const saved = pushBranch(git, { defaultBranch: lane.defaultBranch, base: lane.specBranch }, {
    ...SAVE, commit: head, gate: (branch, commit) => branch === lane.branch ? gate(branch, commit) : { reason: "lane checkout changed" },
  });
  if (saved.kind === "pushed" || (saved.kind !== "refused" && confirmed(git, lane.branch, head))) return;
  return "pushing " + lane.branch + " failed: " + saved.reason;
}

// How many commits came in, or why none did.
function mergeIn(git: Git, name: string): number | Exclude<LaneMerge, { kind: "merged" }> {
  const ref = `refs/remotes/origin/${name}`;
  const count = countCommits(git, [`HEAD..${ref}`]);
  if (!count.ok) return refused(count.reason);
  const commits = count.value;
  if (commits === 0) return 0;
  // Never a fast-forward: other lanes' commits would then look like this worker's own (crew/attempts.ts counts those).
  const merged = git.run(["merge", "-q", "--no-ff", "--no-edit", ref]);
  if (merged.code === 0) return commits;
  const paths = conflictedPaths(git);
  if (paths.length > 0) return { kind: "conflict", with: name, paths };
  return { kind: "refused", reason: `git merge ${name} failed: ${merged.stderr.trim() || `exit ${merged.code}`}` };
}

function notReady(git: Git): string | undefined {
  if (git.run(["rev-parse", "-q", "--verify", "MERGE_HEAD"]).code === 0) return "a merge is in progress here; resolve it and commit first";
  const edits = uncommitted(git);
  if (!edits.ok) return edits.reason;
  return edits.value.tracked.some((path) => !isJournalPath(path)) ? "uncommitted changes here; commit them first" : undefined;
}
