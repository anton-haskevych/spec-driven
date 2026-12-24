import { processGone, processHolder } from "../core/pid-file";
import type { Result } from "../core/result";
import { bookkeeping } from "../hub/change";
import type { Lease } from "../hub/lease";
import { inHub } from "../hub/open";
import { forgetKept } from "../workspaces/kept-folders";

// A folder is given to a session or removed, never both at once. A session that was given one shows its claim there only a
// while later, and removing a big folder takes minutes.

// Longer than either takes.
const TURN_MS = 10 * 60_000;
const REMOVING = "removed by ";

const take = (path: string, holder: string, replaces: (holder: string) => boolean, now: number): Result<Lease | undefined> =>
  inHub((hub) => bookkeeping.takeLease(hub, `folder ${path}`, holder, now, TURN_MS, replaces));

const hasDied = (holder: string) => holder.startsWith(REMOVING) && processGone(holder.slice(REMOVING.length));

// Until the claim shows, nobody removes it. Answers with why it can't be given away.
export function keepFolder(path: string, now = Date.now()): string | undefined {
  const kept = take(path, "given away", (holder) => !holder.startsWith(REMOVING) || hasDied(holder), now);
  if (!kept.ok) return kept.reason;
  if (!kept.value) return "it is being removed. Try again in a moment";
  forgetKept(path);
  return undefined;
}

// Answers with what ends the turn. Undefined: somebody was just given the folder.
export function removeTurn(path: string, now = Date.now()): Result<(() => void) | undefined> {
  const taken = take(path, REMOVING + processHolder(process.pid), hasDied, now);
  if (!taken.ok) return taken;
  const { value: lease } = taken;
  return { ok: true, value: lease && (() => void inHub((hub) => bookkeeping.giveBackLease(hub, lease))) };
}
