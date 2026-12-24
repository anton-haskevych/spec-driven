import { ago } from "../board/cells";
import { attemptsOf, leaveAttempt } from "../claims/claim-attempts";
import { releasedBy } from "../claims/claim-store";
import { claimOfRow, holderOfRow, type ClaimRow } from "../claims/claim-row";
import { remoteHolderName } from "../claims/holder";
import { prClaimGroup } from "../claims/pr-claim";
import { isHere } from "../claims/on-this-computer";
import { releaseClaim } from "../claims/release";
import type { ClaimWorld } from "../claims/world";
import { recordPortsOf } from "../core/git-seams";
import { madeBy } from "../plan/send-first";
import { leavePhase } from "../sessions/listeners";
import { leaveFolder, workHere } from "../sessions/phase-folders";
import type { ClaimDeps } from "./claim";
import { settleLater, STILL_IN_PLACE } from "./take-claim";

interface Releasing { spec: string; phase: string | undefined; session: string | undefined }

export async function releaseCommand(world: ClaimWorld, { spec, phase, session }: Releasing, deps: ClaimDeps): Promise<string> {
  const { places } = deps;
  if (!session) return "claim: no session id; nothing released";
  const about = (claim: { spec: string; phase: string }) => claim.spec === spec && (phase === undefined || claim.phase === phase);
  const own = world.claims.filter((claim) => about(claim) && claim.session === session && isHere(claim, deps.host));
  if (places && !(phase && prClaimGroup(phase)) && own.some(({ cwd }) => cwd !== world.currentPath)) return "claim refused: use the original checkout";
  const waits = own.length ? await ownChangesLeft(world, spec, session, deps) : undefined;
  if (waits) return `claim refused: ${spec} phase ${own.map((claim) => claim.phase).join(", ")} stays yours, because ${waits}. Others would see it free and undone. Run claim release again once they are sent.`;

  const released: string[] = [], refused: string[] = [];
  for (const claim of own) {
    // Noted first. A process that dies once the claim is gone would leave a session that seems to have lost its phase.
    leaveFolder(world.hub, claim, deps.now.getTime());
    const outcome = releaseClaim(world.hub, world.remote, claim);
    if (outcome.kind === "gone") {
      released.push(claim.phase);
      continue;
    }
    workHere(world.hub, { ...claim, host: claim.machine, folder: claim.cwd });
    refused.push(`claim refused: phase ${claim.phase} stays yours, because ${outcome.reason}. Run claim release again once origin answers.`);
  }
  const held = new Set(own.map((claim) => claim.phase)), before = releasedBy(world.hub, world.project, session);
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

// A claim that goes before its session's own changes would show its phase as free and undone. What waits for the board is
// no reason to stay, because that hold keeps others out as well.
async function ownChangesLeft({ git }: ClaimWorld, spec: string, session: string, deps: ClaimDeps): Promise<string | undefined> {
  const left = await recordPortsOf(git, deps)?.changes?.letLeave(madeBy(session, spec)) ?? [];
  const unsent = left.filter(({ held }) => !held), [first] = unsent;
  return first && `${unsent.length} of your changes ${unsent.length === 1 ? "is" : "are"} not on the board yet (#${first.id} ${first.command}${first.problem === undefined ? "" : `: ${first.problem}`})`;
}

// Nobody knew yet whether these were taken. Now nobody wants them.
async function giveUpAttempts(world: ClaimWorld, about: (claim: { spec: string; phase: string }) => boolean, session: string, deps: ClaimDeps) {
  const attempts = attemptsOf(world.hub, world.project, deps.now.getTime());
  const own = attempts.ok ? attempts.value.filter(({ claim: { claim } }) => about(claim) && claim.sessionId === session) : [];
  for (const { claim } of own) leaveAttempt(world.hub, world.project, claim.sha, false);
  if (own.length) await settleLater(world, deps);
}

function takenOverLine({ now, branch }: ClaimWorld, claim: ClaimRow): string {
  const by = remoteHolderName({ holder: holderOfRow(claim), claim: claimOfRow(claim) });
  return `claim: phase ${claim.phase} was taken over by ${by} ${ago(new Date(claim.takenAt), now)} ago; your work is on ${branch ?? "your branch"}`;
}
