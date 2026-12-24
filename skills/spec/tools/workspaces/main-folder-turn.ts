import { processGone, processHolder } from "../core/pid-file";
import type { Result } from "../core/result";
import { bookkeeping } from "../hub/change";
import type { Lease } from "../hub/lease";
import { inHub, type Hub } from "../hub/open";

// The main folder of a clone is moved by rounds and by whoever publishes from it, and each expects it where it left it. So
// one at a time, by a turn that ends with its process.

// Longer than a push with its hooks takes.
const TURN_MS = 30 * 60_000;
const PATIENCE_MS = 10_000;
const LOOK_AGAIN_MS = 50;

const BUSY = "another command is working in the main folder. Try again in a moment";

// Undefined: somebody else has it.
export function takeMainFolder(hub: Hub, commonDir: string, now = Date.now()): Lease | undefined {
  const taken = bookkeeping.takeLease(hub, `main folder ${commonDir}`, processHolder(process.pid), now, TURN_MS, processGone);
  return taken.ok ? taken.value : undefined;
}

// Waits a moment for a round to finish. Answers with what gives the turn back.
export function waitForMainFolder(commonDir: string): Result<() => void> {
  for (const until = Date.now() + PATIENCE_MS; ;) {
    const turn = inHub((hub) => ({ ok: true, value: takeMainFolder(hub, commonDir) }));
    if (!turn.ok) return turn;
    const { value } = turn;
    if (value) return { ok: true, value: () => void inHub((hub) => bookkeeping.giveBackLease(hub, value)) };
    if (Date.now() > until) return { ok: false, reason: BUSY };
    Bun.sleepSync(LOOK_AGAIN_MS);
  }
}

export function inMainFolder<T>(commonDir: string, work: () => T): Result<T> {
  const turn = waitForMainFolder(commonDir);
  if (!turn.ok) return turn;
  try {
    return { ok: true, value: work() };
  } finally {
    turn.value();
  }
}
