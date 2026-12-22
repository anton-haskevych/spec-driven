import { prunedExecution, type PruneEvidence } from "./pruned-execution";
import { claimRef } from "../claims/remote-payload";
import { NETWORK } from "../core/remote-push";
import { fullCommit } from "../core/commit";
import { observedMessage } from "./worker-followup";
import type { OwnedWorker } from "./worker-ownership";
import type { PrDoc } from "../plan/docs/pr-doc";
import { canDispatch } from "./ordinary-capacity";
import { refusedPickup, startupReceipt } from "./pickup-evidence";
import { checkoutProblem, recoveryProblem } from "./worker-progress";
import { workerTitle, receiptId, reservationOf, type ReservedWorker } from "./reservations-document";
import { verifiedHandoff } from "./verified-handoff";
import type { PlanSource } from "../plan/read-plans";
import { prClaimId } from "../claims/pr-claim";
import type { HeldClaim } from "../claims/rules";
import { gitAt, type Git } from "../core/git";
import type { Runner } from "../core/run";
import { parseLaunchTitle, type LaunchTitle } from "../launch/title";
import { endedJob, type Agent } from "../sessions/agents";
import { babysitterVerdict, closeOutVerdict, type CloseOut } from "./close-out";
import { findCrewLine } from "./crew-line";
import { laneFacts, laneTarget, type SpecBranchWorld } from "./lane-close-out";
import type { LaunchedEntry } from "./run-state";

export interface CloseOutWorld extends SpecBranchWorld {
  plans?: PlanSource;
  recoverClaims?: boolean;
  prune?: PruneEvidence;
  verified?: ReadonlyMap<string, ReservedWorker>;
  sessions?: import("../core/result").Result<import("../sessions/live").LiveSession[]>;
  agents: readonly Agent[];
  claims: readonly HeldClaim[];
  report(id: string, session?: string): string | undefined;
  runner: Runner;
}

// Claims carry the session id they were taken under, which can go stale (a parked tab), so a
// launched session's claim is found by its key, never by session id.
export function claimKey(title: LaunchTitle): string | undefined {
  if (title.sub === "babysit" && title.group) return `${title.spec}#${prClaimId(title.group)}`;
  if (title.sub === "execute" && title.phase) return `${title.spec}#${title.phase}`;
  return undefined;
}

export function claimFor(title: LaunchTitle, claims: readonly HeldClaim[]): HeldClaim | undefined {
  const key = claimKey(title);
  return claims.find((held) => held.status !== "remote" && `${held.claim.spec}#${held.claim.phase}` === key);
}

// Unknown liveness counts as live: nothing is closed out over a claim that can't be judged.
export function isClaimLive(held: HeldClaim | undefined): boolean {
  return held !== undefined && (held.status === "live" || held.status === "unknown");
}

export function closeOut(entry: LaunchedEntry, world: CloseOutWorld): CloseOut | undefined {
  const title = parseLaunchTitle(entry.title);
  if (!title) return undefined;
  const agent = world.agents.find((candidate) => candidate.id === entry.id);
  const held = claimFor(title, world.claims);
  const claimLive = isClaimLive(held);
  const lastTurn = world.report(entry.id, agent?.sessionId) ?? "";
  const row = world.verified?.get(entry.id);
  if (world.prune && (world.prune.job !== entry.id || title.sub !== "execute" || !row || !agent))
    return { kind: "missing", missing: ["verified cleanup requires the original execution"] };
  if (title.sub === "babysit" && title.group) {
    const pr = world.plans?.prs(title.spec)?.find(doc => doc.group === title.group);
    if (pr?.state !== "merged" || row?.state !== "owned" || row.handle.session.source.runtime !== "codex")
      return babysitterVerdict(title.group, claimLive, lastTurn);
    return mergedBabysitter(world, entry, title.group, title.spec, row, agent, pr);
  }
  const tree = agent?.cwd ?? held?.claim.workspace;
  if (tree === undefined) return closeOutVerdict({ dirty: false, pushed: false, handedOff: false, claimLive });
  const git = gitAt(tree, world.runner);
  if (row && agent) {
    const r = reservationOf(row);
    const session = "handle" in row ? row.handle.session : row.session;
    if (!session || session.id !== agent.sessionId || receiptId(row) !== entry.id || workerTitle(r.target) !== entry.title
      || agent.name !== entry.title || agent.cwd !== r.cwd || agent.identityUnverified)
      return { kind: "missing", missing: ["worker assignment changed"] };
    if (!endedJob(agent)) return { kind: "missing", missing: ["verified worker shutdown"] };
    if (world.sessions?.ok && world.sessions.value.some(s => s.cwd === tree && s.status !== "idle"))
      return { kind: "missing", missing: ["another active session in checkout"] };
    const refused = refusedPickup(r) || (!!agent.bootstrapStop && agent.bootstrapStop === startupReceipt(r));
    if (world.prune) {
      const lane = r.checkout && laneTarget(title, r.checkout.branch, world);
      const conflict = world.claims.some(({ claim }) => claim.branch === r.checkout?.branch || claim.workspace === r.cwd
        || (claim.spec === title.spec && claim.phase === title.phase));
      if (!lane || !world.plans || refused || conflict || !world.sessions?.ok)
        return { kind: "missing", missing: ["original lane, shutdown or claim release unverified"] };
      return prunedExecution(world.prune, { row, lane, plans: world.plans, agent, entry, runner: world.runner });
    }
    const changed = checkoutProblem(git, r, refused);
    if (changed) return { kind: "missing", missing: [changed] };
    if (!refused && world.plans && r.checkout) {
      const lane = laneTarget(title, r.checkout.branch, world);
      return verifiedHandoff({ git, runner: world.runner, plans: world.plans, row, agent, lane, entry, lastTurn, recoverClaims: world.recoverClaims });
    }
    const reason = world.plans ? recoveryProblem(git, r, world.plans, refused) : "unverified progress";
    if (reason) return { kind: "missing", missing: [reason] };
    if (refused && !held && !isDirty(git))
      return { kind: "ok", report: "stopped before claim", failedStart: true };
    if (refused) return { kind: "missing", missing: ["checkout or claim changed after refusal"] };
  }
  const branch = held?.claim.branch ?? currentBranch(git);
  const lane = branch === undefined ? undefined : laneTarget(title, branch, world);
  if (lane) {
    if (row) lane.initialHead = reservationOf(row).checkout?.head;
    const dirty = isDirty(git);
    const { mergedBack, ...facts } = laneFacts(git, lane, entry.at, lastTurn);
    return closeOutVerdict({ tree, dirty, summary: lastTurn, pushed: mergedBack, ...facts, claimLive, lane: { spec: lane.spec } });
  }
  const crewLine = findCrewLine(lastTurn);
  return closeOutVerdict({
    tree,
    dirty: isDirty(git),
    summary: lastTurn,
    pushed: branch !== undefined && isPushed(git, branch),
    handedOff: branch !== undefined && hasHandoffSince(git, branch, entry.at),
    ...(crewLine ? { crewLine } : {}),
    claimLive,
  });
}

function currentBranch(git: Git): string | undefined {
  const branch = git.out(["branch", "--show-current"]);
  return branch.ok && branch.value ? branch.value : undefined;
}

// An unreadable status counts as dirty: a tree that can't be checked is never handed on.
function isDirty(git: Git): boolean {
  const status = git.out(["status", "--porcelain"]);
  return !status.ok || status.value !== "";
}

function isPushed(git: Git, branch: string): boolean {
  if (git.run(["fetch", "-q", "origin", branch]).code !== 0) return false;
  const head = git.out(["rev-parse", "HEAD"]);
  const remote = git.out(["rev-parse", `origin/${branch}`]);
  return head.ok && remote.ok && head.value === remote.value;
}

function hasHandoffSince(git: Git, branch: string, launchedAt: string): boolean {
  const handoff = git.out(["log", `origin/${branch}`, `--since=${launchedAt}`, "--grep=^\\[handoff\\]", "--format=%H", "-1"]);
  return handoff.ok && handoff.value !== "";
}

function mergedBabysitter(world: CloseOutWorld, entry: LaunchedEntry, group: string, spec: string,
  row: OwnedWorker, agent: Agent | undefined, pr: PrDoc): CloseOut {
  const missing = (reason: string): CloseOut => ({ kind: "missing", missing: [reason] });
  const { handle } = row;
  const { reservation: r } = handle;
  if (!agent || agent.identityUnverified || agent.sessionId !== handle.session.id || receiptId(row) !== entry.id
    || agent.cwd !== r.cwd || agent.name !== entry.title || workerTitle(r.target) !== entry.title
    || !r.checkout || r.checkout.branch !== pr.branch) return missing("babysitter assignment changed");
  if (observedMessage(handle) === null) return missing("worker delivery unconfirmed");
  if (!endedJob(agent) || !world.sessions?.ok || world.sessions.value.some(s => s.cwd === r.cwd && s.status !== "idle"))
    return missing("babysitter shutdown unverified");
  const phase = prClaimId(group);
  if (world.claims.some(h => h.claim.spec === spec && h.claim.phase === phase) || !canDispatch(r.repository, r.target, r.cwd))
    return missing("original " + phase + " claim release unverified");
  const git = gitAt(r.cwd, world.runner);
  const problem = checkoutProblem(git, r, false);
  if (problem || isDirty(git)) return missing(problem ?? "babysitter has unpublished edits");
  const remote = git.out(["ls-remote", "origin", claimRef(spec, phase)], NETWORK);
  if (!remote.ok || remote.value) return missing("remote " + phase + " claim release unverified");
  const head = git.out(["rev-parse", "HEAD"]);
  const plans = world.plans;
  if (!plans || plans.record.kind !== "read" || !plans.record.live || plans.pending || !head.ok || !fullCommit(head.value)
    || !pr.number || pr.headRefOid !== head.value || (r.heldPr && (r.heldPr.number !== pr.number || r.heldPr.head !== head.value)))
    return missing("merged PR publication or checkout HEAD unverified");
  return { kind: "ok", report: "Verified merged PR #" + pr.number,
    publication: { head: head.value, mergedPr: pr.number } };
}
