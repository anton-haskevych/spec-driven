import { ago } from "../board/cells";
import { releasedBy } from "../claims/claim-store";
import { claimOfRow, holderOfRow, type ClaimRow } from "../claims/claim-row";
import { remoteHolderName } from "../claims/holder";
import { prClaimGroup } from "../claims/pr-claim";
import { isHere } from "../claims/on-this-computer";
import { releaseClaim } from "../claims/release";
import type { ClaimWorld } from "../claims/world";
import { senderOf } from "../sync/write-ports";
import { takeSendingWhenLeft } from "../record/sending-turn";
import { bookkeeping } from "../hub/change";
import { givePhasesBack, reserveReturn } from "../sessions/closings";
import { leavePhase } from "../sessions/listeners";
import { leaveFolder, workHere } from "../sessions/phase-folders";
import { cloneHere } from "../workspaces/clone-hub";
import type { ClaimDeps } from "./claim";

export const STILL_IN_PLACE = "Its place on this computer is still held. Check the original checkout before you go on.";

interface Releasing { spec: string; phase: string | undefined; session: string | undefined }

export async function releaseCommand(world: ClaimWorld, { spec, phase, session }: Releasing, deps: ClaimDeps): Promise<string> {
  const { places } = deps;
  if (!session) return "claim: no session id; nothing released";
  const about = (claim: { spec: string; phase: string }) => claim.spec === spec && (phase === undefined || claim.phase === phase);
  const own = world.claims.filter((claim) => about(claim) && claim.session === session && isHere(claim, deps.host));
  if (places && !(phase && prClaimGroup(phase)) && own.some(({ cwd }) => cwd !== world.currentPath)) return "claim refused: use the original checkout";
  if (own.length && world.remote) return giveBackLater(world, own, session, deps);

  const released: string[] = [], refused: string[] = [];
  for (const claim of own) {
    // Noted first. A process that dies once the claim is gone would leave a session that seems to have lost its phase.
    const lease = reserveReturn(world.hub, claim, deps.now.getTime());
    if (!lease.ok) { refused.push("claim refused: " + lease.reason); continue; }
    let outcome;
    try {
      leaveFolder(world.hub, claim, deps.now.getTime());
      outcome = releaseClaim(world.hub, undefined, claim);
    } finally { bookkeeping.giveBackLease(world.hub, lease.value); }
    if (outcome.kind === "gone") {
      released.push(claim.phase);
      continue;
    }
    workHere(world.hub, { ...claim, host: claim.machine, folder: claim.cwd });
    refused.push(`claim refused: phase ${claim.phase} stays yours, because ${outcome.reason}. Run claim release again.`);
  }
  const held = new Set(own.map((claim) => claim.phase)), before = releasedBy(world.hub, world.project, session, deps.host);
  // Also what a release that died in the middle gave back.
  const gone = [...released, ...before.ok ? before.value.filter((claim) => about(claim) && !held.has(claim.phase)).map((claim) => claim.phase) : []];
  // No news tells it about these any more, so the answer does.
  const unheard = gone.filter((each) => {
    const left = leavePhase(world.hub, session, spec, each);
    return left.ok && left.value;
  });
  const line = [
    ...(released.length > 0 ? [`claim: released ${spec} phase ${released.join(", ")}`] : []),
    ...refused,
    ...world.claims.filter((claim) => about(claim) && claim.takenFrom === session).map((claim) => takenOverLine(world, claim)),
  ].join("\n") || `claim: nothing to release for ${spec}${unheard.length ? `. You don't have phase ${unheard.join(", ")} any more` : ""}`;
  const free = refused.length > 0 && !released.length || !places || await places.leave(session, spec, phase && !refused.length ? [phase] : gone);
  return free ? line : `${line}\n${STILL_IN_PLACE}`;
}

// A claim that goes before its session's own changes would show its phase as free and undone. So whoever sends them gives it
// back after them, and nobody waits here. One that origin never heard of is free at once.
async function giveBackLater(world: ClaimWorld, own: readonly ClaimRow[], session: string, deps: ClaimDeps): Promise<string> {
  const { hub, git } = world, here = cloneHere(git), [{ spec }] = own as [ClaimRow], phases = own.map(({ phase }) => phase);
  const stays = (reason: string) => `claim refused: ${spec} phase ${phases.join(", ")} stays yours, because this computer could not note that you give it back (${reason}). Run claim release again.`;
  if (!here.ok) return stays(here.reason);
  const noted = givePhasesBack(hub, here.value.commonDir, own, deps.later?.head, deps.now.getTime(), deps.later?.saves);
  if (!noted.ok) return stays(noted.reason);
  for (const phase of phases) leavePhase(hub, session, spec, phase);
  await sendSoon(world, deps);
  const free = noted.value, going = phases.filter((phase) => !free.includes(phase));
  const line = [
    ...(free.length ? [`claim: released ${spec} phase ${free.join(", ")}`] : []),
    ...(going.length ? [`claim: ${spec} phase ${going.join(", ")} goes back by itself, once what this session saved is on origin`] : []),
  ].join("\n");
  return !deps.places || await deps.places.leave(session, spec, phases) ? line : `${line}\n${STILL_IN_PLACE}`;
}

// Whoever sends now can be of an older version, which leaves this. So without a turn the new process waits for one.
export async function sendSoon({ git, hub, project }: ClaimWorld, deps: ClaimDeps): Promise<void> {
  const here = cloneHere(git), turn = takeSendingWhenLeft(hub, project, Date.now());
  if (here.ok) await senderOf(deps)({ project, commonDir: here.value.commonDir, ...(turn && { turn }) });
}

function takenOverLine({ now, branch }: ClaimWorld, claim: ClaimRow): string {
  const by = remoteHolderName({ holder: holderOfRow(claim), claim: claimOfRow(claim) });
  return `claim: phase ${claim.phase} was taken over by ${by} ${ago(new Date(claim.takenAt), now)} ago; your work is on ${branch ?? "your branch"}`;
}
