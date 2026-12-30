import { processGone } from "../core/pid-file";
import { bookkeeping } from "../hub/change";
import type { Lease } from "../hub/lease";
import { read, type Hub } from "../hub/open";
import { SCHEMA } from "../hub/schema";
import { isSomethingLeft, takeSendingWhenLeft } from "../record/sending-turn";

// Longer than a sender goes on without a remote.
const LONGEST_MS = 40 * 60_000;
const LOOK_AGAIN_MS = 2_000;

interface Waiting { hub: Hub; project: string; holder: string; now(): number; pause(ms: number): Promise<void> }

// One of an older version may no longer write, or finds nothing left because it doesn't know what is. It keeps its place until it ends, so every version has a place of its own.
const placeFor = (project: string) => `next to send ${project} (${SCHEMA})`;

// For what a closed session gives back, while somebody else sends. That can be the sender of an older version, which leaves
// it, and no later command may come. Undefined: nothing is left, or somebody waits for this already.
export async function waitForTurn({ hub, project, holder, now, pause }: Waiting): Promise<Lease | undefined> {
  const until = now() + LONGEST_MS, place = bookkeeping.takeLease(hub, placeFor(project), holder, now(), LONGEST_MS, processGone);
  if (!place.ok || !place.value) return undefined;
  try {
    while (now() < until) {
      const turn = takeSendingWhenLeft(hub, project, now()), left = read(hub, (db) => isSomethingLeft(db, project, now()));
      if (turn || !left.ok || !left.value) return turn;
      await pause(LOOK_AGAIN_MS);
    }
  } finally { bookkeeping.giveBackLease(hub, place.value); }
  return undefined;
}
