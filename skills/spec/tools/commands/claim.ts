import { loadClaimWorld, type ClaimWorld } from "../claims/world";
import { isDeepStrictEqual } from "node:util";
import type { Entering, PhasePlaces } from "../claims/phase-places";
import { prClaimGroup } from "../claims/pr-claim";
import { hostname } from "node:os";
import { ago } from "../board/cells";
import { claimStatus, holderName, isStale, takeRefusal, unknownReason, type ClaimContext } from "../claims/rules";
import { attemptClaim, loadClaims, releaseClaims, type Claim, type TakeOutcome } from "../claims/store";
import { remoteClaimOf, type RemoteClaim } from "../claims/remote";
import { remoteHolderName } from "../claims/holder";
import { mirrorRelease, mirrorTake, sameHolder } from "../claims/remote-take";
import { ownSessionId } from "../sessions/own";
import type { WorkerReservation } from "../crew/worker-ownership";
import { systemBoardDeps, type BoardDeps } from "./board";
import { placesInFiles } from "./claim-files";
import { startHold, takeBack } from "./claim-hold";
import { pushAfterTake } from "./claim-push";
import { executionDeps } from "./crew/runtime";
import type { Held, Start } from "../crew/rules/release-hold";

const TAKE_OVER_FLAG = "--take-over";
const TAKE_OVER_HINT = 'say "take it over" to take it anyway';
const OFFLINE_TAKE = "claim: origin unreachable; claimed locally only";

export const CLAIM_USAGE = "claim take <spec> <phase> [--take-over] | claim release <spec> [<phase>] | claim list";

export interface ClaimDeps extends BoardDeps {
  host: string;
  // Without them only the claims themselves count.
  places?: PhasePlaces;
  assigned?: boolean;
}

export function systemClaimDeps(root: string, worker?: WorkerReservation): ClaimDeps {
  return { ...systemBoardDeps(), host: hostname(), places: placesInFiles(root, executionDeps(), worker) };
}

export async function claimCommand(projectDir: string, args: readonly string[], deps: ClaimDeps = systemClaimDeps(projectDir)): Promise<string> {
  const passOn = args[0] === "release" && args.length === 4 && args[3] === "--continue";
  const takeOver = args.includes(TAKE_OVER_FLAG);
  const [action, spec, phase, ...extra] = (passOn ? args.slice(0, 3) : args).filter((arg) => arg !== TAKE_OVER_FLAG);
  const list = action === "list" && !spec;
  const valid = spec && !extra.length && ((action === "take" && phase) || (action === "release" && !takeOver));
  if (!action || (!list && !valid)) return `usage: ${CLAIM_USAGE}`;
  const loaded = await loadClaimWorld(projectDir, deps, { action, spec });
  if (!loaded.ok) return (action === "take" ? "claim refused: " : "claim: ") + loaded.reason;
  const world = loaded.value;
  if (!spec) return listClaims(world);
  const session = ownSessionId(deps.env);
  if (action === "release") return releaseCommand(world, { spec, phase, session, passOn }, deps.places);
  return phase ? takeCommand(projectDir, world, { spec, phase, session, takeOver }, deps) : CLAIM_USAGE;
}

const STILL_IN_PLACE = "Its place on this computer is still held. Check the original checkout before you go on.";

async function releaseCommand(world: ClaimWorld, { spec, phase, session, passOn }: { spec: string; phase: string | undefined; session: string | undefined; passOn: boolean }, places: PhasePlaces | undefined): Promise<string> {
  const { currentPath: cwd } = world;
  const own = world.previous.filter((claim) => claim.spec === spec && claim.sessionId === session && (!phase || claim.phase === phase));
  if (places && session && !(phase && prClaimGroup(phase)) && own.some((claim) => claim.workspace !== cwd)) return "claim refused: use the original checkout";
  if (passOn && !(session && phase && own.length && (places?.passOn?.({ spec, phase, session, cwd }) ?? true))) return "claim refused: continuation assignment changed";
  const line = release(world, spec, phase, session);
  const left = !places || !session || !world.released || await places.leave(session, spec, phase ? [phase] : world.released);
  return left ? line : `${line}\n${STILL_IN_PLACE}`;
}

interface Taking { spec: string; phase: string; session: string | undefined; takeOver: boolean }

async function takeCommand(projectDir: string, world: ClaimWorld, { spec, phase, session, takeOver }: Taking, deps: ClaimDeps): Promise<string> {
  const { places } = deps;
  if (places) world.context.evidence = await places.judge(world.previous.filter((claim) => claim.spec === spec && claim.phase === phase && claim.sessionId !== session));
  const refusal = phaseRefusal(world, spec, phase, takeOver) ?? holderRefusal(world, spec, phase, session, takeOver);
  if (refusal) return refusal;
  const who: Entering | undefined = session === undefined ? undefined : { spec, phase, session, cwd: world.currentPath, ...(world.branch && { branch: world.branch }), ...nameIn(world, session) };
  const entered = who && await places?.enter(who);
  if (entered && !entered.ok) return "claim refused: " + entered.reason;
  const leave = async () => !places || !who || places.leave(who.session, spec, [phase]);
  const { line, publication, taken } = take(world, spec, phase, session, takeOver);
  if (world.refused && !await leave()) return `${line}\n${STILL_IN_PLACE}`;
  if (!publication) return line;
  const notes: string[] = [];
  if (who && taken) {
    const starting = { spec, phase, claim: taken.claim, published: taken.published };
    const held = startHold(projectDir, deps, starting);
    if (held) return refuseHeld(held, () => takeBack(world, starting, who.session), starting, leave);
    // Only an admitted claim is noted.
    const noted = places?.claimed(who, taken);
    if (noted && !noted.ok) notes.push(`claim: this computer could not note that you have it (${noted.reason}). Run claim take again`);
  }
  return pushAfterTake(projectDir, deps.runner, [line, ...notes].join("\n"), deps.assigned && publication === "initial" ? world.layout : undefined);
}

async function refuseHeld(held: Held, withdraw: () => string | undefined, { spec, phase, claim }: { spec: string; phase: string; claim: Start["claim"] }, free: () => Promise<boolean>): Promise<string> {
  const refused = `claim refused: ${spec} phase ${phase}: ${held.reason}.`;
  // Nobody could tell, and the work may already be under way.
  if (held.unread && claim !== "new") return `${refused} Your claim stays. Don't start or go on until it answers.`;
  const stuck = withdraw();
  if (stuck) return `${refused} The claim is still there (${stuck}). Take it again when origin answers, or run claim release ${spec} ${phase}.`;
  return await free() ? `${refused} The claim was taken back. Don't start; hand off.` : `${refused}\n${STILL_IN_PLACE}`;
}

interface Taken {
  claim: Start["claim"];
  record: Claim;
  published: boolean;
  // Absent when origin already had this session's claim.
  sha?: string;
}

function take(world: ClaimWorld, spec: string, phase: string, sessionId: string | undefined, takeOver: boolean): { line: string; publication?: "save" | "initial"; taken?: Taken } {
  const previous = world.previous.find(c => c.spec === spec && c.phase === phase);
  const stale = (existing: Claim) => isDeepStrictEqual(previous, existing) && mayReplace(world, existing, takeOver);
  if (!sessionId) return { line: heldWithoutSession(world, spec, phase, stale) };
  const prior = takeOver && world.remote?.fetch();
  const authorized = prior && prior.ok && remoteClaimOf(prior.value, spec, phase);
  const claim = newClaim(world, spec, phase, sessionId);
  const { outcome, undo } = attemptClaim(world.dir, claim, stale);
  world.refused = outcome.kind === "held";
  const line = describeTake(outcome, spec, phase, world.context);
  if (outcome.kind === "held") return { line };
  const displaced = outcome.kind === "took-over" ? outcome.from : undefined;
  const kind = outcome.kind === "already-yours" ? "own" : displaced ? "take-over" : "new";
  if (!world.remote) return { line: withTheirBranch(line, displaced), publication: "save", taken: { claim: kind, record: claim, published: false } };
  const payload = { claim: displaced ? { ...claim, takenFrom: displaced.sessionId } : claim, holder: world.holder };
  const mirrored = mirrorTake(world.remote, payload, (existing, holder) =>
    (!!authorized && sameHolder(authorized.holder, holder) && isDeepStrictEqual(authorized.claim, existing)) ||
    (existing.sessionId === displaced?.sessionId && sameHolder(holder, world.holder) &&
      existing.workspace === displaced.workspace && existing.claimedAt === displaced.claimedAt));
  if (mirrored.kind === "held") {
    if (undo && !undo()) return { line: "claim refused: local claim changed during mirroring, recheck both copies" };
    world.refused = outcome.kind !== "already-yours";
    return { line: remoteRefusal(mirrored.by, spec, phase, world.now) };
  }
  if (mirrored.kind === "offline") return { line: line + "\n" + OFFLINE_TAKE, publication: "save", taken: { claim: kind, record: claim, published: false } };
  const fresh = outcome.kind === "taken" && mirrored.kind === "mirrored" && !takeOver;
  const remoteFrom = mirrored.kind === "took-over" ? mirrored.from : undefined;
  const taken: Taken = { claim: kind === "new" && remoteFrom ? "take-over" : kind, record: payload.claim, published: true, ...(outcome.kind !== "already-yours" && mirrored.sha && { sha: mirrored.sha }) };
  const told = displaced || !remoteFrom ? line : `claim: took over ${spec} phase ${phase} from ${remoteHolderName(remoteFrom)}`;
  return { line: withTheirBranch(told, remoteFrom?.claim ?? displaced, world.remote), publication: fresh ? "initial" : "save", taken };
}

function phaseRefusal(world: ClaimWorld, spec: string, phase: string, takeOver: boolean): string | undefined {
  const view = { activity: world.activity, currentPath: world.currentPath, baseState: world.context.baseStates.get(spec), ownState: world.ownState, layout: world.layout };
  const missing = takeRefusal(spec, phase, { ...view, activity: new Map() });
  if (missing) return `claim refused: ${missing}`;
  const busy = takeOver ? undefined : takeRefusal(spec, phase, view);
  return busy ? `claim refused: ${busy}; ${TAKE_OVER_HINT}` : undefined;
}

function mayReplace({ context }: ClaimWorld, claim: Claim, takeOver: boolean): boolean {
  const status = claimStatus(claim, context);
  return status !== "unknown" && (takeOver || isStale(status));
}

// Asked before anything is changed. The claim's own file decides once more when it is taken.
function holderRefusal(world: ClaimWorld, spec: string, phase: string, session: string | undefined, takeOver: boolean): string | undefined {
  const holder = world.previous.find((claim) => claim.spec === spec && claim.phase === phase);
  return !holder || holder.sessionId === session || mayReplace(world, holder, takeOver) ? undefined : refusedBy(holder, spec, phase, world.context);
}

function withTheirBranch(taken: string, previous: Claim | undefined, remote?: ClaimWorld["remote"]): string {
  if (!previous?.branch) return taken;
  const onOrigin = remote?.hasBranch(previous.branch);
  const where = onOrigin === undefined ? "" : onOrigin ? " (on origin)" : " (not on origin)";
  return `${taken}\nclaim: their work is on ${previous.branch}${where}`;
}

function remoteRefusal(holder: RemoteClaim | undefined, spec: string, phase: string, now: Date): string {
  if (!holder) return `claim refused: recheck ${spec} phase ${phase} on origin with a compatible writer`;
  const by = `${remoteHolderName(holder)} ${ago(new Date(holder.claim.claimedAt), now)} ago`;
  return `claim refused: ${spec} phase ${phase} is claimed by ${by}; ${TAKE_OVER_HINT}`;
}

function heldWithoutSession(world: ClaimWorld, spec: string, phase: string, stale: (claim: Claim) => boolean): string {
  const { claims, unreadable } = loadClaims(world.dir);
  const holder = claims.find((claim) => claim.spec === spec && claim.phase === phase && !stale(claim));
  if (holder) return refusedBy(holder, spec, phase, world.context);
  if (unreadable.includes(`${spec}#${phase}.json`)) return refusedBy("unreadable", spec, phase, world.context);
  return "claim: no session id; not claimed";
}

function newClaim(world: ClaimWorld, spec: string, phase: string, sessionId: string): Claim {
  const { name: sessionName } = nameIn(world, sessionId);
  return {
    spec,
    phase,
    sessionId,
    ...(sessionName ? { sessionName } : {}),
    workspace: world.currentPath,
    ...(world.branch ? { branch: world.branch } : {}),
    claimedAt: world.now.toISOString(),
  };
}

function nameIn({ context: { sessions } }: ClaimWorld, id: string): { name?: string } {
  const name = sessions.ok ? sessions.value.find(({ sessionId }) => sessionId === id)?.name : undefined;
  return name ? { name } : {};
}

function describeTake(outcome: TakeOutcome, spec: string, phase: string, context: ClaimContext): string {
  switch (outcome.kind) {
    case "taken":
      return `claim: took ${spec} phase ${phase}`;
    case "already-yours":
      return `claim: ${spec} phase ${phase} is already yours`;
    case "took-over":
      return `claim: took over ${spec} phase ${phase} from ${holderName(outcome.from)} (${claimStatus(outcome.from, context)})`;
    case "held":
      return refusedBy(outcome.by, spec, phase, context);
  }
}

function refusedBy(holder: Claim | "unreadable", spec: string, phase: string, context: ClaimContext): string {
  if (holder === "unreadable") return `claim refused: ${spec} phase ${phase} has an unreadable claim file; remove it if no session holds it`;
  const held = `claim refused: ${spec} phase ${phase} is claimed by ${holderName(holder)} in ${holder.workspace}`;
  // A take-over is refused as well while nobody can say whether that session works.
  return claimStatus(holder, context) === "unknown"
    ? held + ". Cannot tell whether it still works: " + unknownReason(holder, context) + ". Next: release it from that session, or try again."
    : held + "; " + TAKE_OVER_HINT;
}

function release(world: ClaimWorld, spec: string, phase: string | undefined, sessionId: string | undefined): string {
  if (!sessionId) return "claim: no session id; nothing released";
  const mirrored = world.remote ? mirrorRelease(world.remote, spec, phase, { sessionId, holder: world.holder }) : undefined;
  if (mirrored?.kind === "refused") return `claim refused: ${mirrored.reason}`;
  if (mirrored?.kind === "offline")
    return `claim refused: origin did not confirm release (${mirrored.reason}). Local claims retained. Retry release when origin responds.`;
  const local = releaseClaims(world.dir, sessionId, spec, phase).map((claim) => claim.phase);
  const takenOver = takenOverLines(world, spec, phase, sessionId, mirrored?.kind === "released" ? mirrored.takenOver : []);
  const released = [...new Set([...local, ...(mirrored?.kind === "released" ? mirrored.phases : [])])].filter((id) => !takenOver.has(id));
  world.released = released;
  const lines = [
    ...(released.length > 0 ? [`claim: released ${spec} phase ${released.join(", ")}`] : []),
    ...takenOver.values(),
  ];
  return lines.length > 0 ? lines.join("\n") : `claim: nothing to release for ${spec}`;
}

// By phase; origin's view wins because it names the machine.
function takenOverLines(world: ClaimWorld, spec: string, phase: string | undefined, sessionId: string, remote: readonly RemoteClaim[]): Map<string, string> {
  const line = (id: string, by: string, since: string) => `claim: phase ${id} was taken over by ${by} ${ago(new Date(since), world.now)} ago; your work is on ${world.branch ?? "your branch"}`;
  const local = loadClaims(world.dir).claims.filter((claim) => claim.takenFrom === sessionId && claim.spec === spec && (phase === undefined || claim.phase === phase));
  return new Map([
    ...local.map((claim) => [claim.phase, line(claim.phase, holderName(claim), claim.claimedAt)] as const),
    ...remote.map((theirs) => [theirs.claim.phase, line(theirs.claim.phase, remoteHolderName(theirs), theirs.claim.claimedAt)] as const),
  ]);
}

function listClaims(world: ClaimWorld): string {
  const { claims, unreadable } = loadClaims(world.dir);
  const lines = [
    ...claims.map((claim) => `${claim.spec}#${claim.phase}  ${claimStatus(claim, world.context)}  ${holderName(claim)}  ${claim.workspace}`),
    ...unreadable.map((name) => `${name}  unreadable`),
  ];
  return lines.length > 0 ? lines.join("\n") : "claim: no claims";
}
