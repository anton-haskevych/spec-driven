import { forgetAttempt, leaveAttempt } from "../claims/claim-attempts";
import { claimOfRow, holderOfRow, type ClaimRow } from "../claims/claim-row";
import { storeReleased, storeTaken, takeHere, type ReadClaim } from "../claims/claim-store";
import { encodeRemotePayload, type RemoteClaim } from "../claims/remote-payload";
import { remoteHolderName } from "../claims/holder";
import type { Entering } from "../claims/phase-places";
import type { Claim } from "../claims/claim";
import { WORKER_CHOICE_REFUSAL, type ClaimChoice } from "../claims/request";
import { isHere } from "../claims/on-this-computer";
import { releaseClaim, releaseOnRemote } from "../claims/release";
import { claimStatus, isStale, takeRefusal } from "../claims/rules";
import { takeOnRemote } from "../claims/take-claim";
import type { ClaimWorld } from "../claims/world";
import { senderOf } from "../sync/write-ports";
import type { Result } from "../core/result";
import type { Held, Start } from "../crew/rules/release-hold";
import { verifyStart } from "../crew/verify-start";
import { startHold } from "../plan/release-request";
import { isRecent, lastSignOf } from "../context/last-sign";
import { readPlansAt } from "../plan/read-plans";
import { takeSendingWhenLeft } from "../record/sending-turn";
import { closingsOf, holdsDocuments, keepPhase } from "../sessions/closings";
import { listen } from "../sessions/listen";
import { lostPhaseOf, workHere } from "../sessions/phase-folders";
import { cloneHere } from "../workspaces/clone-hub";
import type { ClaimDeps } from "./claim";
import { askFirst, describeTake, elsewhereRefusal, refusedBy, TAKE_OVER_HINT } from "./claim-answers";
import { pushAfterTake } from "./claim-push";

export const STILL_IN_PLACE = "Its place on this computer is still held. Check the original checkout before you go on.";

// `word`: what a person said about somebody else's phase.
export interface Taking { spec: string; phase: string; session: string | undefined; word?: ClaimChoice }

// What `take` got, before anybody asked whether it may stay.
interface Taken {
  kind: Start["claim"];
  // Whoever had it before.
  from?: ClaimRow | RemoteClaim;
  line: string;
  // Origin has it, and the hub doesn't know yet.
  pushed?: { claim: ReadClaim; since: number; isOwn?: true };
}

export async function takeCommand(projectDir: string, world: ClaimWorld, taking: Taking, deps: ClaimDeps): Promise<string> {
  const { spec, phase, session, word } = taking, { places } = deps;
  if (word && deps.assigned) return WORKER_CHOICE_REFUSAL;
  const isIt = (claim: { spec: string; phase: string }) => claim.spec === spec && claim.phase === phase;
  if (places) world.context.evidence = await places.judge(world.previous.filter((claim) => isIt(claim) && claim.sessionId !== session));
  const had = world.claims.find(isIt), isOwn = had !== undefined && had.session === session && isHere(had, deps.host);
  if (had && !isOwn && session && word === "continue" && lostPhaseOf(world.hub, world.project, session, taking)) {
    return `claim refused: ${had.person} now holds phase ${phase} of ${spec} on ${had.machine}. Ask first, or ${TAKE_OVER_HINT}.`;
  }
  const refusal = phaseRefusal(world, spec, phase, word !== undefined) ?? (had && !isOwn ? await holderRefusal(projectDir, world, had, word, deps) : undefined);
  if (refusal) return refusal;
  if (!session) return "claim: no session id; not claimed";

  const kept = keepPhase(world.hub, { project: world.project, session, spec, phase }, Date.now());
  if (!kept.ok) return `claim refused: ${spec} phase ${phase}: ${kept.reason}. Nothing was taken.`;

  const replaces = had !== undefined && !isOwn;
  // Asked before anything moves, or a refused take-over would cost the other session its claim.
  const closed = replaces ? startHold(projectDir, deps, { spec, phase, claim: "take-over" }) : undefined;
  if (closed) return `claim refused: ${spec} phase ${phase}: ${closed.reason}. Nothing was taken.`;

  const takesOver = word === "take it over" || isOwn || (replaces && word !== undefined);
  const who: Entering = { spec, phase, session, cwd: world.currentPath, ...(world.branch && { branch: world.branch }), ...nameIn(world, session), takesOver };
  const entered = await places?.enter(who);
  if (entered && !entered.ok) return "claim refused: " + entered.reason;
  const refuse = async (line: string) => !places || await places.leave(session, spec, [phase]) ? line : `${line}\n${STILL_IN_PLACE}`;

  if (replaces && holdsDocuments(world.hub, world.project, spec)) return refuse("claim refused: saved documents are still being published");
  const taken = take(world, newClaim(world, spec, phase, session), { had, isOwn }, deps);
  if (!taken.ok) {
    await settleLater(world, deps);
    return refuse(taken.reason);
  }
  const { kind, pushed, line } = taken.value;
  const held = claimHold(projectDir, deps, world, taking, taken.value);
  if (held && !(held.unread && kind !== "new")) return refuseHeld(world, held, { spec, phase, had, pushed: pushed?.claim }, deps, refuse);
  if (pushed) {
    const stored = storeTaken(world.hub, world.project, pushed.claim, pushed.since, pushed.isOwn);
    if (!stored.ok) return refuse(`claim refused: origin has your claim, and this computer could not note it (${stored.reason}). Run claim take again.`);
    if (!stored.value) return refuse(`claim refused: ${spec} phase ${phase} changed hands meanwhile. Run claim take again to see who has it.`);
  }
  // Nobody could tell, and the work may already be under way.
  if (held) return `claim refused: ${spec} phase ${phase}: ${held.reason}. Your claim stays. Don't start or go on until it answers.`;
  // Only an admitted claim is noted.
  listen(world.hub, world.project, session, { spec, phase }, deps.now.getTime(), deps.host);
  const owner = pushed?.claim.holder ?? (isOwn ? holderOfRow(had) : world.holder);
  workHere(world.hub, { project: world.project, spec, phase, session, folder: world.currentPath, person: owner.user, host: owner.host });
  const noted = places?.claimed(who);
  const notes = noted && !noted.ok ? [`claim: this computer could not note that you have it (${noted.reason}). Run claim take again`] : [];
  return pushAfterTake(projectDir, deps.runner, [line, ...notes].join("\n"), world);
}

function claimHold(projectDir: string, deps: ClaimDeps, world: ClaimWorld, { spec, phase }: Taking, { pushed, kind }: Taken) {
  const { assigned, runner } = deps;
  const fresh = pushed && !pushed.isOwn;
  return startHold(projectDir, deps, { spec, phase, claim: kind,
    ...(fresh && { selected: world.selected, fileBase: world.fileBase }),
    verify: fresh && assigned && !assigned.hasClaimed
      ? plans => verifyStart(projectDir, runner, plans, { ...assigned, spec, phase, local: true }) : undefined });
}

function take(world: ClaimWorld, claim: Claim, { had, isOwn: isAlready }: { had: ClaimRow | undefined; isOwn: boolean }, deps: ClaimDeps): Result<Taken> {
  const { hub, project, remote, holder, context } = world, { spec, phase } = claim;
  if (isAlready) return { ok: true, value: { kind: "own", line: describeTake({ kind: "already-yours" }, spec, phase, context) } };
  const isLocal = had && isHere(had, deps.host);
  const from = had && { from: had }, displaced = had && claimOfRow(had);
  const line = displaced && isLocal ? describeTake({ kind: "took-over", from: displaced }, spec, phase, context)
    : had ? `claim: took over ${spec} phase ${phase} from ${remoteHolderName({ holder: holderOfRow(had), claim: claimOfRow(had) })}` : describeTake({ kind: "taken" }, spec, phase, context);
  const kind = had ? "take-over" as const : "new" as const;
  if (!remote) {
    const payload = { claim: displaced ? { ...claim, takenFrom: displaced.sessionId } : claim, holder };
    const here = takeHere(hub, project, { ...payload, sha: "", body: encodeRemotePayload(payload.claim, holder) }, (row) => row.session === had?.session);
    if (!here.ok) return { ok: false, reason: `claim refused: ${here.reason}` };
    return here.value.held && here.value.had ? { ok: false, reason: refusedBy(claimOfRow(here.value.had), context) } : { ok: true, value: { kind, ...from, line: withTheirBranch(line, had?.branch) } };
  }
  const outcome = takeOnRemote({ hub, project, remote, pid: process.pid, now: () => Date.now() }, { claim, holder }, had && { claim: claimOfRow(had), holder: holderOfRow(had), sha: had.sha ?? "" });
  switch (outcome.kind) {
    case "taken": {
      const { claim: found, since, isOwn } = outcome;
      if (isOwn) return { ok: true, value: { kind: "own", pushed: { claim: found, since, isOwn }, line: describeTake({ kind: "already-yours" }, spec, phase, context) } };
      // Whoever had it can have left in between.
      const told = outcome.from ? withTheirBranch(line, outcome.from.claim.branch, remote) : describeTake({ kind: "taken" }, spec, phase, context);
      return { ok: true, value: { kind: outcome.from ? "take-over" : "new", ...(outcome.from && from), pushed: { claim: found, since }, line: told } };
    }
    case "held": return { ok: false, reason: elsewhereRefusal(outcome.by, deps.now) };
    case "nothing": return { ok: false, reason: `claim refused: Nothing was taken: ${outcome.reason}. Try again once origin answers.` };
    case "unknown": return { ok: false, reason: `claim refused: Don't know yet whether ${spec} phase ${phase} is yours: ${outcome.reason}. Don't start. Run claim take again in a moment.` };
  }
}

interface Withdrawing { spec: string; phase: string; had: ClaimRow | undefined; pushed: ReadClaim | undefined }

async function refuseHeld(world: ClaimWorld, held: Held, { spec, phase, had, pushed }: Withdrawing, deps: ClaimDeps, refuse: (line: string) => Promise<string>): Promise<string> {
  const { hub, project, remote } = world, refused = `claim refused: ${spec} phase ${phase}: ${held.reason}.`;
  const gone = pushed && remote ? releaseOnRemote(remote, { spec, phase, sha: pushed.sha }) : had ? releaseClaim(hub, remote, had) : { kind: "gone" } as const;
  if (gone.kind === "stays") {
    if (!pushed) return `${refused} The claim is still there (${gone.reason}). Run claim release ${spec} ${phase} once origin answers.`;
    leaveAttempt(hub, project, pushed.sha, false);
    await settleLater(world, deps);
    return refuse(`${refused} The claim is still there (${gone.reason}). It is taken back by itself once origin answers. Don't start; hand off.`);
  }
  if (pushed) {
    forgetAttempt(hub, project, pushed.sha);
    // Whoever had it before lost it with this take.
    if (had) storeReleased(hub, had, Infinity);
  }
  return refuse(`${refused} The claim was taken back. Don't start; hand off.`);
}

// Starts who looks after claims without an answer, unless somebody does already.
export async function settleLater({ git, hub, project }: ClaimWorld, deps: ClaimDeps): Promise<void> {
  const here = cloneHere(git), turn = takeSendingWhenLeft(hub, project, Date.now());
  if (here.ok && turn) await senderOf(deps)({ project, commonDir: here.value.commonDir, turn });
}

function phaseRefusal(world: ClaimWorld, spec: string, phase: string, takeOver: boolean): string | undefined {
  const view = { activity: world.activity, currentPath: world.currentPath, baseState: world.context.baseStates.get(spec), ownState: world.ownState, layout: world.layout };
  const missing = takeRefusal(spec, phase, { ...view, activity: new Map() });
  if (missing) return `claim refused: ${missing}`;
  const busy = takeOver ? undefined : takeRefusal(spec, phase, view);
  return busy ? `claim refused: ${busy}; ${TAKE_OVER_HINT}` : undefined;
}

// A session on this computer can be judged. One elsewhere keeps its claim until a person says otherwise, and "continue" is
// enough when nobody showed life there for an hour.
async function holderRefusal(projectDir: string, { git, hub, project, previous, context, now }: ClaimWorld, had: ClaimRow, word: Taking["word"], deps: ClaimDeps): Promise<string | undefined> {
  const local = previous.find(({ spec, phase }) => spec === had.spec && phase === had.phase);
  const held = { claim: claimOfRow(had), holder: holderOfRow(had) };
  if (!local && word === "continue") {
    const sign = await lastSignOf({ git, cwd: projectDir, plans: readPlansAt(projectDir, deps, now), runner: deps.runner, asyncRunner: deps.asyncRunner }, held);
    return isRecent(sign, now) ? askFirst(held, sign, now) : undefined;
  }
  if (!local) return word ? undefined : elsewhereRefusal(held, now);
  // It gave the phase back, and the rest of its work is still on its way. This computer shows that work already, so whoever
  // goes on here takes the claim as it is, and others never see the phase free. Its commits go first.
  const closings = closingsOf(hub, project, had.session), going = closings.ok ? closings.value.find(({ phase }) => phase?.spec === had.spec && phase.phase === had.phase) : undefined;
  if (going) return going.head === undefined ? undefined : `claim refused: ${had.spec} phase ${had.phase} was just given back, and its last commits are still being sent. Try again in a moment`;
  const status = claimStatus(local, context);
  return status !== "unknown" && (word === "take it over" || isStale(status)) ? undefined : refusedBy(local, context);
}

function withTheirBranch(taken: string, branch: string | undefined, remote?: ClaimWorld["remote"]): string {
  if (!branch) return taken;
  const onOrigin = remote?.hasBranch(branch);
  const where = onOrigin === undefined ? "" : onOrigin ? " (on origin)" : " (not on origin)";
  return `${taken}\nclaim: their work is on ${branch}${where}`;
}

function newClaim(world: ClaimWorld, spec: string, phase: string, sessionId: string): Claim {
  const { name: sessionName } = nameIn(world, sessionId);
  return { spec, phase, sessionId, ...(sessionName && { sessionName }), workspace: world.currentPath, ...(world.branch && { branch: world.branch }), claimedAt: world.now.toISOString() };
}

function nameIn({ context: { sessions } }: ClaimWorld, id: string): { name?: string } {
  const name = sessions.ok ? sessions.value.find(({ sessionId }) => sessionId === id)?.name : undefined;
  return name ? { name } : {};
}
