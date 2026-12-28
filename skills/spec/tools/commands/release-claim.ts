import { ago } from "../board/cells";
import { attemptsOf, leaveAttempt } from "../claims/claim-attempts";
import { releasedBy } from "../claims/claim-store";
import { claimOfRow, holderOfRow, type ClaimRow } from "../claims/claim-row";
import { remoteHolderName } from "../claims/holder";
import { prClaimGroup } from "../claims/pr-claim";
import { isHere } from "../claims/on-this-computer";
import { releaseClaim } from "../claims/release";
import type { ClaimWorld } from "../claims/world";
import { madeBy } from "../plan/send-first";
import { seamsOf } from "../core/git-seams";
import { takeSendingWhenLeft } from "../record/sending-turn";
import { unsentChanges } from "../record/unsent";
import { bookkeeping } from "../hub/change";
import { givePhasesBack, holdsDocuments, reserveReturn } from "../sessions/closings";
import { leavePhase } from "../sessions/listeners";
import { leaveFolder, workHere } from "../sessions/phase-folders";
import { cloneHere } from "../workspaces/clone-hub";
import type { ClaimDeps } from "./claim";
import { settleLater, STILL_IN_PLACE } from "./take-claim";

type About = (claim: { spec: string; phase: string }) => boolean;
interface Releasing { spec: string; phase: string | undefined; session: string | undefined }

export async function releaseCommand(world: ClaimWorld, { spec, phase, session }: Releasing, deps: ClaimDeps): Promise<string> {
  const { places } = deps;
  if (!session) return "claim: no session id; nothing released";
  const about = (claim: { spec: string; phase: string }) => claim.spec === spec && (phase === undefined || claim.phase === phase);
  const own = world.claims.filter((claim) => about(claim) && claim.session === session && isHere(claim, deps.host));
  if (places && !(phase && prClaimGroup(phase)) && own.some(({ cwd }) => cwd !== world.currentPath)) return "claim refused: use the original checkout";
  if (own.length && world.remote && (deps.later || holdsDocuments(world.hub, world.project, spec) || hasOwnChangesLeft(world, spec, session))) return giveBackLater(world, own, about, session, deps);

  const released: string[] = [], refused: string[] = [];
  for (const claim of own) {
    // Noted first. A process that dies once the claim is gone would leave a session that seems to have lost its phase.
    const lease = reserveReturn(world.hub, claim, deps.now.getTime());
    if (!lease.ok) { refused.push("claim refused: " + lease.reason); continue; }
    let outcome;
    try {
      leaveFolder(world.hub, claim, deps.now.getTime());
      outcome = releaseClaim(world.hub, world.remote, claim);
    } finally { bookkeeping.giveBackLease(world.hub, lease.value); }
    if (outcome.kind === "gone") {
      released.push(claim.phase);
      continue;
    }
    workHere(world.hub, { ...claim, host: claim.machine, folder: claim.cwd });
    refused.push(`claim refused: phase ${claim.phase} stays yours, because ${outcome.reason}. Run claim release again once origin answers.`);
  }
  const held = new Set(own.map((claim) => claim.phase)), before = releasedBy(world.hub, world.project, session, deps.host);
  // Also what a release that died in the middle gave back.
  const gone = [...released, ...before.ok ? before.value.filter((claim) => about(claim) && !held.has(claim.phase)).map((claim) => claim.phase) : []];
  for (const each of gone) leavePhase(world.hub, session, spec, each);
  await giveUpAttempts(world, about, session, deps);
  // Also after a refused one, because leaving asked for what is only in the folder.
  if (own.length) await settleLater(world, deps);
  const line = [
    ...(released.length > 0 ? [`claim: released ${spec} phase ${released.join(", ")}`] : []),
    ...refused,
    ...world.claims.filter((claim) => about(claim) && claim.takenFrom === session).map((claim) => takenOverLine(world, claim)),
  ].join("\n") || `claim: nothing to release for ${spec}`;
  const free = refused.length > 0 && !released.length || !places || await places.leave(session, spec, phase && !refused.length ? [phase] : gone);
  return free ? line : `${line}\n${STILL_IN_PLACE}`;
}

// A claim that goes before its session's own changes would show its phase as free and undone. So whoever sends them gives it
// back after them, and nobody waits here.
async function giveBackLater(world: ClaimWorld, own: readonly ClaimRow[], about: About, session: string, deps: ClaimDeps): Promise<string> {
  const { hub, project, git } = world, here = cloneHere(git), [{ spec }] = own as [ClaimRow], phases = own.map(({ phase }) => phase);
  const stays = (reason: string) => `claim refused: ${spec} phase ${phases.join(", ")} stays yours, because this computer could not note that you give it back (${reason}). Run claim release again.`;
  if (!here.ok) return stays(here.reason);
  const { commonDir } = here.value, noted = givePhasesBack(hub, commonDir, own, deps.later?.head, deps.now.getTime(), deps.later?.saves);
  if (!noted.ok) return stays(noted.reason);
  for (const phase of phases) leavePhase(hub, session, spec, phase);
  await giveUpAttempts(world, about, session, deps);
  // Whoever sends now can be an older version, which leaves this. So without a turn the new process waits for one.
  const turn = takeSendingWhenLeft(hub, project, Date.now());
  await seamsOf(deps).startSender({ project, commonDir, ...(turn && { turn }) });
  const line = `claim: ${spec} phase ${phases.join(", ")} goes back by itself, once what this session saved is on origin`;
  return !deps.places || await deps.places.leave(session, spec, phases) ? line : `${line}\n${STILL_IN_PLACE}`;
}

// What waits for the board is no reason to wait, because that hold keeps others out as well.
function hasOwnChangesLeft({ hub, project }: ClaimWorld, spec: string, session: string): boolean {
  const unsent = unsentChanges(hub, project), isOwn = madeBy(session, spec);
  return !unsent.ok || unsent.value.some((change) => !change.held && isOwn(change));
}

// Nobody knew yet whether these were taken. Now nobody wants them.
async function giveUpAttempts(world: ClaimWorld, about: About, session: string, deps: ClaimDeps) {
  const attempts = attemptsOf(world.hub, world.project, deps.now.getTime());
  const own = attempts.ok ? attempts.value.filter(({ claim: { claim } }) => about(claim) && claim.sessionId === session) : [];
  for (const { claim } of own) leaveAttempt(world.hub, world.project, claim.sha, false);
  if (own.length) await settleLater(world, deps);
}

function takenOverLine({ now, branch }: ClaimWorld, claim: ClaimRow): string {
  const by = remoteHolderName({ holder: holderOfRow(claim), claim: claimOfRow(claim) });
  return `claim: phase ${claim.phase} was taken over by ${by} ${ago(new Date(claim.takenAt), now)} ago; your work is on ${branch ?? "your branch"}`;
}
