import { phaseCommandName } from "../record/change-words";
import { heldBy } from "../claims/claim-row";
import { claimsIn } from "../claims/claim-store";
import { isHere } from "../claims/on-this-computer";
import { read, type Hub } from "../hub/open";
import { pushedCommit, readTickIntent } from "../plan/ops/tick";
import type { Brought } from "../record/next-group";
import type { UnsentChange } from "../record/unsent";
import { crewId } from "../runtime/identity";
import { closingsIn } from "../sessions/closings";
import { lostPhaseOf } from "../sessions/phase-folders";

export interface PendingCommit { spec: string; sha: string; branch: string }

export function bringTickCommit(hub: Hub, project: string, change: UnsentChange, send: (commit: PendingCommit) => Brought): Brought {
  const tick = phaseCommandName(change.command) === "tick" ? readTickIntent(change.args) : undefined;
  const commit = tick?.unpushed && pushedCommit(tick.evidence);
  if (!tick || !commit) return { kind: "pushed" };
  const actor = change.actor ?? tick.actor ?? change.facts, session = actor ? crewId(actor.ref) : tick.session;
  const lost = session && lostPhaseOf(hub, project, session, tick);
  if (lost) return { kind: "gone", reason: lost };

  const { spec, phase } = tick;
  const seen = read(hub, (db) => ({
    claim: claimsIn(db, project).find((row) => row.spec === spec && row.phase === phase),
    closing: session && closingsIn(db, project, session).find((row) => row.phase?.spec === spec && row.phase.phase === phase),
  }));
  if (!seen.ok) return { kind: "offline", reason: seen.reason };
  const { claim, closing } = seen.value;
  if (claim) {
    const host = actor?.host ?? (closing ? closing.host : undefined);
    if (!isHere(claim, host) || (closing && claim.session === session && !heldBy(claim, closing)))
      return { kind: "gone", reason: `this session no longer has phase ${phase} of ${spec}, ${claim.person} does. The saved tick stayed off their branch` };
  }
  return send({ spec, ...commit });
}
