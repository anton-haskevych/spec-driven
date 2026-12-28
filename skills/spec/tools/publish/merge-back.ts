import { uncommitted } from "../workspaces/changes";
import type { Git } from "../core/git";
import { isJournalPath } from "../core/spec-folders";
import { conflictedPaths } from "../core/git-status";
import { leasePush, NETWORK, type PushOutcome } from "../core/remote-push";
import type { Publication } from "./publish";
import { pushBranch, SAVE, type PushGate } from "./push";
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
  const fetched = git.out(["fetch", "-q", "origin", lane.specBranch, lane.defaultBranch], NETWORK);
  if (!fetched.ok) return { kind: "refused", reason: `fetching ${lane.specBranch} and ${lane.defaultBranch} failed (${fetched.reason})` };
  const counts: number[] = [];
  for (const name of [lane.specBranch, lane.defaultBranch]) {
    const merged = mergeIn(git, name);
    if (typeof merged !== "number") return merged;
    counts.push(merged);
  }
  return { kind: "merged", specBranch: counts[0] ?? 0, main: counts[1] ?? 0 };
}

// The lane goes to its own name first, so nothing is lost when the spec branch moved. The lease is a forced push;
// checking HEAD holds the fetched tip first is what keeps it a fast-forward.
export function pushLane(git: Git, lane: LaneRef, gate: PushGate, publish?: (source: string) => Publication, watch?: PushWatch): LanePush {
  const blocked = notReady(git);
  if (blocked) return { kind: "refused", reason: blocked };
  const fetched = git.out(["fetch", "-q", "origin", lane.specBranch], NETWORK);
  if (!fetched.ok) return { kind: "refused", reason: `fetching ${lane.specBranch} failed (${fetched.reason})` };
  const tip = git.out(["rev-parse", "--verify", "-q", `refs/remotes/origin/${lane.specBranch}^{commit}`]);
  if (!tip.ok) return { kind: "refused", reason: `no origin/${lane.specBranch}` };
  if (git.run(["merge-base", "--is-ancestor", tip.value, "HEAD"]).code !== 0) return { kind: "moved" };
  const saved = pushBranch(git, { defaultBranch: lane.defaultBranch, base: lane.specBranch }, { ...SAVE, gate });
  if (saved.kind !== "pushed") return { kind: "refused", reason: `pushing ${lane.branch} failed: ${saved.reason}` };
  const commits = count(git, `${tip.value}..HEAD`);
  if (commits > 0) {
    const landed = moveSpecBranch(git, lane, tip.value, gate, watch);
    if (landed.kind === "held") return landed;
    if (landed.kind === "refused") return { kind: "moved" };
    if (landed.kind === "offline") return { kind: "refused", reason: `pushing to ${lane.specBranch} failed (${landed.reason})` };
  }
  if (!publish) return { kind: "pushed", commits };
  const landedHead = git.out(["rev-parse", "HEAD"]);
  if (!landedHead.ok) return { kind: "pushed", commits, docs: { ok: false, reason: landedHead.reason } };
  const docs = publish(landedHead.value);
  if (!docs.ok || docs.value.kind !== "published") return { kind: "pushed", commits, docs };
  if (!docs.value.snapshotMerged.ok) return { kind: "pushed", commits, docs, unsaved: docs.value.snapshotMerged.reason };
  return { kind: "pushed", commits, docs, ...savedAgain(git, lane, landedHead.value, gate, watch) };
}

// Publishing merged the snapshot back here: without a second save that merge exists on this machine only. It goes
// onto the spec branch too, because close-check and prune count a lane merged back only while origin/<lane> is
// inside origin/feat/<spec>. The lease is the head this call just landed there.
function savedAgain(git: Git, lane: LaneRef, landedHead: string, gate: PushGate, watch?: PushWatch): { unsaved?: string } {
  const saved = pushBranch(git, { defaultBranch: lane.defaultBranch, base: lane.specBranch }, { ...SAVE, gate });
  if (saved.kind !== "pushed") return { unsaved: saved.reason };
  if (count(git, `${landedHead}..HEAD`) === 0) return {};
  const landed = moveSpecBranch(git, lane, landedHead, gate, watch);
  if (landed.kind === "held") return { unsaved: landed.reason };
  if (landed.kind === "refused") return { unsaved: `${lane.specBranch} moved` };
  return landed.kind === "offline" ? { unsaved: `pushing to ${lane.specBranch} failed (${landed.reason})` } : {};
}

function moveSpecBranch(git: Git, lane: LaneRef, from: string, gate: PushGate, watch: PushWatch | undefined): PushOutcome | Extract<LanePush, { kind: "held" }> {
  const head = git.out(["rev-parse", "HEAD"]);
  if (!head.ok) return { kind: "offline", reason: head.reason };
  const hold = gate(lane.specBranch, head.value);
  if (hold) return { kind: "held", reason: hold.reason, ...(hold.unread && { unread: hold.unread }) };
  const ref = `refs/heads/${lane.specBranch}`;
  watch?.before(from, head.value);
  const landed = leasePush(git, ref, from, `${head.value}:${ref}`);
  if (landed.kind === "refused") watch?.refused(from, head.value);
  return landed;
}

// How many commits came in, or why none did.
function mergeIn(git: Git, name: string): number | Exclude<LaneMerge, { kind: "merged" }> {
  const ref = `refs/remotes/origin/${name}`;
  const commits = count(git, `HEAD..${ref}`);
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

function count(git: Git, range: string): number {
  const counted = git.out(["rev-list", "--count", range]);
  return counted.ok ? Number(counted.value) : 0;
}
