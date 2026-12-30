import { heldBy, type ClaimRow } from "../claims/claim-row";
import { claimsIn } from "../claims/claim-store";
import { releaseClaim } from "../claims/release";
import type { RemotePort } from "../claims/remote";
import { bookkeeping } from "../hub/change";
import { read, type Hub } from "../hub/open";
import { namesSpec } from "../record/change-kinds";
import { unsentIn, type UnsentChange } from "../record/unsent";
import { crewId } from "../runtime/identity";
import { beginGivingBack, closingsOf, currentClosing, forgetClosing, type Closing } from "../sessions/closings";
import { phaseFoldersIn } from "../sessions/phase-folders";
import type { Sent } from "./send";

// Gives back what closed sessions still have on the remote. The order that protects other computers is kept here: first what
// the session saved, then its claim. A claim that went before them would show its phase as free and undone.

export interface GiveBackPorts {
  hub: Hub;
  project: string;
  now(): number;
  // Who does it. Only to tell two of them apart.
  by: string;
  remote: Pick<RemotePort, "remove" | "fetch">;
  // Whether origin has this commit, as far as the clone it was made in knows.
  isOnOrigin(commonDir: string, sha: string): boolean;
  // Takes the session's document off the board. Answers with why the remote didn't.
  endSession(closing: Closing): Promise<string | undefined>;
}

type Step = "done" | { waits: string } | { problem: string };

export async function giveBack(ports: GiveBackPorts, goesOn: () => boolean): Promise<Sent> {
  const closings = closingsOf(ports.hub, ports.project);
  if (!closings.ok) return { kind: "problem", reason: closings.reason };
  let count = 0, waits: string | undefined;
  for (const closing of closings.value) {
    if (!goesOn()) break;
    const step = await giveOneBack(ports, closing);
    // The next one has the same remote.
    if (step !== "done" && "problem" in step) return { kind: "problem", reason: step.problem };
    if (step === "done") count++;
    else waits ??= step.waits;
  }
  return waits !== undefined ? { kind: "blocked", reason: waits } : count ? { kind: "sent", count } : { kind: "nothing" };
}

async function giveOneBack(ports: GiveBackPorts, closing: Closing): Promise<Step> {
  const { hub, project, now } = ports, seen = read(hub, (db) => ({
    // One that waits for something on the board can take days, and that hold keeps others out as well.
    current: currentClosing(db, closing),
    unsent: unsentIn(db, project).filter((change) => !change.held && isOf(closing, change)).length,
    folders: phaseFoldersIn(db, project).filter((row) => row.session === closing.session && isOn(closing, row)),
    asked: phaseFoldersIn(db, project, true).some((row) => row.session === closing.session && isOn(closing, row)),
    claim: claimsIn(db, project).find((row) => isOn(closing, row) && heldBy(row, closing)),
  }));
  if (!seen.ok) return { problem: seen.reason };
  if (seen.value.claim?.unsent) return { waits: "its claim is not on origin yet" };
  if (!seen.value.current) return { waits: "waiting for the current document save" };
  const { unsent, folders, asked, claim } = seen.value;
  if (unsent) return { waits: `${unsent} of its changes ${unsent === 1 ? "is" : "are"} not on the board yet` };
  if (!closing.phase) {
    const phases = closingsOf(hub, project, closing.session);
    if (!phases.ok || phases.value.some(({ phase }) => phase)) return { waits: "it still has a phase" };
    const problem = await ports.endSession(closing);
    return problem === undefined ? forget(hub, closing) : { problem };
  }
  // Given back already, or somebody took it over.
  if (!claim) return forget(hub, closing);
  if (asked) return { waits: "what is in its folder is not on origin yet" };
  // A copy has the commits that may not go to their branch.
  if (closing.head && !ports.isOnOrigin(closing.commonDir, closing.head) && !folders.some(({ copy }) => copy)) return { waits: `${closing.head.slice(0, 7)} is not on origin yet` };
  return release(ports, closing, claim, now());
}

function release({ hub, by, remote }: GiveBackPorts, closing: Closing, claim: ClaimRow, now: number): Step {
  const lease = beginGivingBack(hub, closing, claim, by, now);
  if (!lease.ok) return { problem: lease.reason };
  if (!lease.value) return { waits: "somebody else is at its claim" };
  try {
    const released = releaseClaim(hub, remote, claim);
    return released.kind === "gone" ? forget(hub, closing) : { problem: released.reason };
  } finally { bookkeeping.giveBackLease(hub, lease.value); }
}

function forget(hub: Hub, closing: Closing): Step {
  const gone = forgetClosing(hub, closing);
  return gone.ok ? "done" : { problem: gone.reason };
}

// A phase waits for what its session did on that spec, the session itself for everything.
function isOf({ session, phase }: Closing, change: UnsentChange): boolean {
  const { actor } = change;
  if (actor === undefined || crewId(actor.ref) !== session) return false;
  return !phase || namesSpec(change, phase.spec);
}

const isOn = ({ phase }: Closing, at: { spec: string; phase: string }): boolean => at.spec === phase?.spec && at.phase === phase.phase;
