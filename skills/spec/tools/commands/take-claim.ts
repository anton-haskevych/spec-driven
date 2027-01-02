import { claimOfRow, holderOfRow, type ClaimRow } from "../claims/claim-row";
import { takeHere } from "../claims/claim-store";
import { encodeRemotePayload } from "../claims/remote-payload";
import { remoteHolderName } from "../claims/holder";
import type { Entering } from "../claims/phase-places";
import type { Claim } from "../claims/claim";
import { WORKER_CHOICE_REFUSAL, type ClaimChoice } from "../claims/request";
import { isHere } from "../claims/on-this-computer";
import { claimStatus, isStale, takeRefusal } from "../claims/rules";
import { takeUnsent } from "../claims/unsent-claims";
import type { ClaimWorld } from "../claims/world";
import type { Result } from "../core/result";
import type { Held, Start } from "../crew/rules/release-hold";
import { verifyStart } from "../crew/verify-start";
import { knownHold } from "../plan/release-request";
import { isRecent, lastSignOf } from "../context/last-sign";
import { readPlansAt, type PlanSource } from "../plan/read-plans";
import { recordViewOf } from "../record/read";
import { closingsOf, holdsDocuments, keepPhase } from "../sessions/closings";
import { listen } from "../sessions/listen";
import { lostPhaseOf, workHere } from "../sessions/phase-folders";
import { HEADS } from "../sync/fetch";
import { remoteRefs } from "../sync/remote-refs";
import { resolveSpec } from "../core/spec-folders";
import { gitAt } from "../core/git";
import { afterMergeOf } from "../pr/after-merge";
import { aboutTheBranch } from "./claim-branch";
import type { ClaimDeps } from "./claim";
import { askFirst, describeTake, elsewhereRefusal, refusedBy, TAKE_OVER_HINT } from "./claim-answers";
import { releaseCommand, sendSoon, STILL_IN_PLACE } from "./release-claim";

// `word`: what a person said about somebody else's phase.
export interface Taking { spec: string; phase: string; session: string | undefined; word?: ClaimChoice }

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
  if (kept.value) await sendSoon(world, deps);

  const replaces = had !== undefined && !isOwn, plans = readPlansAt(projectDir, deps, deps.now);
  // By what this computer knows. The sender asks origin about the release again once the claim is there.
  const closed = startProblem(projectDir, plans, taking, isOwn ? "own" : had ? "take-over" : "new", deps);
  if (closed && isOwn && !closed.unread) return giveBackHeld(world, had, closed.reason, deps);
  if (closed) return `claim refused: ${spec} phase ${phase}: ${closed.reason}. ${isOwn ? "Your claim stays. Don't go on until that is settled" : "Nothing was taken"}.`;

  const takesOver = word === "take it over" || isOwn || (replaces && word !== undefined);
  const who: Entering = { spec, phase, session, cwd: world.currentPath, ...(world.branch && { branch: world.branch }), ...nameIn(world, session), takesOver };
  const entered = await places?.enter(who);
  if (entered && !entered.ok) return "claim refused: " + entered.reason;
  const refuse = async (line: string) => !places || await places.leave(session, spec, [phase]) ? line : `${line}\n${STILL_IN_PLACE}`;

  if (replaces && holdsDocuments(world.hub, world.project, spec)) return refuse("claim refused: saved documents are still being published");
  const refused = isOwn ? undefined : await take(world, newClaim(world, spec, phase, session), had, deps);
  if (refused) return refuse(refused);
  // Only an admitted claim is noted.
  listen(world.hub, world.project, session, { spec, phase }, deps.now.getTime(), deps.host);
  // Of one that origin doesn't have yet, whoever sends it notes the folder.
  if (isOwn ? !had.unsent : !world.remote) {
    const { user: person, host } = isOwn ? holderOfRow(had) : world.holder;
    workHere(world.hub, { project: world.project, spec, phase, session, folder: world.currentPath, person, host });
  }
  const noted = places?.claimed(who);
  const notes = noted && !noted.ok ? [`claim: this computer could not note that you have it (${noted.reason}). Run claim take again`] : [];
  return aboutTheBranch(projectDir, deps.runner, [takenLine(world, taking, had, isOwn, deps), ...notes].join("\n"), { ...world, view: recordViewOf((plans.published ?? plans).record),
    afterMerge(branch) {
      const found = resolveSpec(projectDir, spec);
      return typeof found === "string" ? { kind: "over" } : afterMergeOf(gitAt(projectDir, deps.runner), plans.published ?? plans, found, phase, branch);
    } });
}

function startProblem(projectDir: string, plans: PlanSource, { spec, phase }: Taking, claim: Start["claim"], { assigned, runner }: ClaimDeps): Held | undefined {
  const held = knownHold(plans, { spec, phase, claim });
  if (held || claim !== "new" || !assigned || assigned.hasClaimed) return held;
  const reason = verifyStart(projectDir, runner, plans.published ?? plans, { ...assigned, spec, phase, local: true });
  return reason === undefined ? undefined : { reason };
}

// The hub decides at once, for everybody on this computer. Answers with why it isn't theirs.
async function take(world: ClaimWorld, claim: Claim, had: ClaimRow | undefined, deps: ClaimDeps): Promise<string | undefined> {
  const { hub, project, remote, holder, context } = world;
  const taken = remote ? takeUnsent(hub, project, { claim, holder }, had, Date.now()) : takeWithoutOrigin(world, claim, had);
  if (!taken.ok) return `claim refused: ${claim.spec} phase ${claim.phase}: ${taken.reason}`;
  if (taken.value) return isHere(taken.value, deps.host) ? refusedBy(claimOfRow(taken.value), context) : elsewhereRefusal({ claim: claimOfRow(taken.value), holder: holderOfRow(taken.value) }, deps.now);
  if (remote) await sendSoon(world, deps);
  return undefined;
}

function takeWithoutOrigin({ hub, project, holder }: ClaimWorld, claim: Claim, had: ClaimRow | undefined): Result<ClaimRow | undefined> {
  const payload = { claim: had ? { ...claim, takenFrom: had.session } : claim, holder };
  const here = takeHere(hub, project, { ...payload, sha: "", body: encodeRemotePayload(payload.claim, holder) }, (row) => row.session === had?.session);
  return here.ok ? { ok: true, value: here.value.held ? here.value.had : undefined } : here;
}

function takenLine(world: ClaimWorld, { spec, phase }: Taking, had: ClaimRow | undefined, isOwn: boolean, { host }: ClaimDeps): string {
  const { context } = world;
  if (isOwn || !had) return describeTake({ kind: isOwn ? "already-yours" : "taken" }, spec, phase, context);
  const line = isHere(had, host) ? describeTake({ kind: "took-over", from: claimOfRow(had) }, spec, phase, context)
    : `claim: took over ${spec} phase ${phase} from ${remoteHolderName({ holder: holderOfRow(had), claim: claimOfRow(had) })}`;
  return withTheirBranch(world, line, had.branch);
}

// It has the phase and may not go on with it.
async function giveBackHeld(world: ClaimWorld, had: ClaimRow, reason: string, deps: ClaimDeps): Promise<string> {
  const { spec, phase, session } = had, given = await releaseCommand(world, { spec, phase, session }, deps);
  return `claim refused: ${spec} phase ${phase}: ${reason}. Don't start; hand off.\n${given}`;
}

function phaseRefusal(world: ClaimWorld, spec: string, phase: string, takeOver: boolean): string | undefined {
  const view = { activity: world.activity, currentPath: world.currentPath, currentBranch: world.branch, baseState: world.context.baseStates.get(spec), ownState: world.ownState, layout: world.layout };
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

function withTheirBranch({ hub, project, remote }: ClaimWorld, taken: string, branch: string | undefined): string {
  if (!branch) return taken;
  const listed = remote ? remoteRefs(hub, project) : undefined;
  const where = !listed?.ok || !listed.value.readAt ? "" : listed.value.tips.has(HEADS + branch) ? " (on origin)" : " (not on origin)";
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
