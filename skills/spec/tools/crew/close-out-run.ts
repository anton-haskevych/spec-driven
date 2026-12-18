import { recoveryProblem } from "./worker-progress";
import { reservationOf, type ReservedWorker } from "./reservations-document";
import { sameSession } from "../runtime/identity";
import type { PlanSource } from "../plan/read-plans";
import { prClaimId } from "../claims/pr-claim";
import type { HeldClaim } from "../claims/rules";
import { gitAt, type Git } from "../core/git";
import type { Runner } from "../core/run";
import { parseLaunchTitle, type LaunchTitle } from "../launch/title";
import type { Agent } from "../sessions/agents";
import { babysitterVerdict, closeOutVerdict, type CloseOut } from "./close-out";
import { findCrewLine } from "./crew-line";
import { laneFacts, laneTarget, type SpecBranchWorld } from "./lane-close-out";
import type { LaunchedEntry } from "./run-state";

export interface CloseOutWorld extends SpecBranchWorld {
  plans?: PlanSource;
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
  if (title.sub === "babysit" && title.group) return babysitterVerdict(title.group, claimLive, lastTurn);
  const tree = agent?.cwd ?? held?.claim.workspace;
  if (tree === undefined) return closeOutVerdict({ dirty: false, pushed: false, handedOff: false, claimLive });
  const git = gitAt(tree, world.runner);
  const row = world.verified?.get(entry.id);
  if (row && agent) {
    const r = reservationOf(row);
    if (agent.state !== "done" && agent.state !== "stopped") return { kind: "missing", missing: ["verified worker shutdown"] };
    if (world.sessions?.ok && world.sessions.value.some(s => s.cwd === tree && s.status !== "idle"))
      return { kind: "missing", missing: ["another active session in checkout"] };
    const reason = world.plans ? recoveryProblem(git, r, world.plans, agent) : "unverified progress";
    if (reason) return { kind: "missing", missing: [reason] };
    if (agent.preClaimRefusal && row.state === "owned" && !held && !isDirty(git))
      return { kind: "ok", report: "stopped before claim", failedStart: true };
    if (agent.preClaimRefusal) return { kind: "missing", missing: ["checkout or claim changed after refusal"] };
  }
  const branch = held?.claim.branch ?? currentBranch(git);
  if (row?.state === "owned") {
    const phase = world.plans?.joined(title.spec)?.phases.find(p => p.id === title.phase);
    const missing = reportProblem(lastTurn, row.handle, entry.at, phase);
    if (missing) return { kind: "missing", missing: [missing] };
  }
  const lane = branch === undefined ? undefined : laneTarget(title, branch, world);
  if (lane) {
    if (row) lane.initialHead = reservationOf(row).checkout?.head;
    const dirty = isDirty(git);
    const { mergedBack, ...facts } = laneFacts(git, lane, entry.at, lastTurn);
    return closeOutVerdict({ tree, dirty, pushed: mergedBack, ...facts, claimLive, lane: { spec: lane.spec } });
  }
  const crewLine = findCrewLine(lastTurn);
  return closeOutVerdict({
    tree,
    dirty: isDirty(git),
    pushed: branch !== undefined && isPushed(git, branch),
    handedOff: branch !== undefined && hasHandoffSince(git, branch, entry.at),
    ...(crewLine ? { crewLine } : {}),
    claimLive,
  });
}

function reportProblem(text: string, handle: import("./worker-ownership").WorkerHandle, at: string,
  phase?: import("../plan/docs/phase-doc").PhaseDoc) {
  const crew = findCrewLine(text);
  if (!crew || !/^Crew: needs you \d+.* · say if wrong \d+ · PR group ready \S+ · next (?:same phase|phase [\w.-]+|nothing) · servers stopped .+/.test(crew.raw))
    return "complete Crew: line in the completed turn";
  const note = phase?.handoff;
  if (crew.next === "same phase" && phase && (!note?.note.trim() || (note.actor && !sameSession(note.actor.ref, handle.session))
    || !(Date.parse(note.at) >= Date.parse(at)))) return "published continuation from this worker";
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
