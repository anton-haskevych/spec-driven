import type { PollClock } from "../pr/babysit/poll";
import type { CrewAtWork } from "./crew-store";
import { waitReason } from "./wait-loop";
import type { CrewWatch } from "./watch-crew";

// Keeps every running crew going while its overseer is quiet. It only notices that a crew should look again. The look
// itself is a tick of that crew.

export interface CoordinatorPorts {
  crews(): readonly CrewAtWork[];
  watch(crew: CrewAtWork): { watch: CrewWatch; close(): void };
  // A tick of this crew that says nothing to its overseer. "unread": the board or a host gave no answer.
  tick(crew: CrewAtWork): Promise<"looked" | "unread" | "failed">;
  // A start found no slot, or nobody knows what came of one.
  wantsRetry(crew: CrewAtWork): boolean;
  // Its overseer finds out from its own tick what is wrong.
  callOverseer(crew: CrewAtWork): void;
  keepsTurn(): boolean;
  // Not while a crew is at work.
  leavesTurn(): boolean;
  clock: PollClock;
}

// Often enough to renew the turn, and to notice a crew that was just started.
const ROUND_MS = 2000;
const LOOK_AGAIN_MS = 20_000;
const LONGEST_REST_MS = 60_000;

export async function coordinateCrews(ports: CoordinatorPorts): Promise<void> {
  const watched = new Set<string>();
  let isOurs = true;
  const isAtWork = ({ id, overseer, home }: CrewAtWork) => isOurs && ports.crews().some((now) => now.id === id && now.overseer === overseer && now.home === home);
  try {
    while (ports.keepsTurn()) {
      for (const crew of ports.crews()) {
        if (watched.has(crew.id)) continue;
        watched.add(crew.id);
        void lookAfter(crew, () => isAtWork(crew), ports).finally(() => watched.delete(crew.id));
      }
      if (!watched.size && ports.leavesTurn()) return;
      await ports.clock.sleep(ROUND_MS);
    }
  } finally { isOurs = false; }
}

// One crew that can't be watched stops none of the others.
async function lookAfter(crew: CrewAtWork, isAtWork: () => boolean, ports: CoordinatorPorts): Promise<void> {
  const { clock } = ports;
  let watched: ReturnType<CoordinatorPorts["watch"]> | undefined;
  let ticks = 0, failures = 0;
  try {
    while (isAtWork()) {
      const { watch } = watched ??= ports.watch(crew);
      const isQuiet = !watch.isNew() && await staysQuiet(watch, clock);
      if (!isAtWork()) return;
      if (isQuiet) ticks = 0;
      if (isQuiet && !ports.wantsRetry(crew)) continue;
      const result = await ports.tick(crew);
      failures = result === "failed" ? failures + 1 : 0;
      if (failures === 2) ports.callOverseer(crew);
      ticks++;
      // What a tick can't settle would call for the next one at once.
      await clock.sleep(result === "looked" ? Math.min(LONGEST_REST_MS, 1000 * 2 ** ticks) : LONGEST_REST_MS);
    }
  } catch {
    ports.callOverseer(crew);
    await clock.sleep(LONGEST_REST_MS);
  } finally { watched?.close(); }
}

async function staysQuiet(watch: CrewWatch, clock: PollClock): Promise<boolean> {
  const reason = await waitReason({ ids: [], timeoutMs: LOOK_AGAIN_MS, intervalMs: LOOK_AGAIN_MS }, clock, watch, watch);
  return reason.kind === "heartbeat";
}
