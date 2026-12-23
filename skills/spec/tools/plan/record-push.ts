import { boardRefusal } from "../sessions/board-writer";
import type { PushWatch } from "../publish/push-watch";
import { dropEntry, flushOutbox, listOutbox, queueIntent } from "../record/outbox";
import { validateRecordDoc } from "./kinds";
import type { BranchPushIntent } from "./ops/branch-push";
import type { RecordWorld } from "./record-send";

export interface PushRecorder {
  watch: PushWatch;
  // Sends what is waiting here, an earlier push's entry included. Says so when it stays on this machine.
  send(): Promise<string | undefined>;
}

// Kept in the queue before the push: after a crash or a lost reply nothing is left to push, and the old tip is gone.
// An entry whose push never landed is harmless, because the chain is read back from the branch's tip.
export function pushRecorder(world: RecordWorld, branch: Omit<BranchPushIntent, "from" | "to">): PushRecorder {
  const { port, outbox } = world;
  const queued = new Map<string, number>();
  const key = (from: string, to: string) => `${from} ${to}`;
  return {
    watch: {
      before(from, to) {
        if (!port || !outbox || boardRefusal(world)) return;
        const args: BranchPushIntent = { ...branch, from, to };
        queued.set(key(from, to), queueIntent(outbox, { session: world.actor?.ref.id, actor: world.actor, command: "pushed", args }, world.now));
      },
      refused(from, to) {
        const entry = queued.get(key(from, to));
        if (outbox && entry !== undefined) dropEntry(outbox, entry);
      },
    },
    async send() {
      if (!port || !outbox) return undefined;
      await flushOutbox(port, outbox, world.runners, { validate: validateRecordDoc, boardSession: world.boardSession });
      const waiting = listOutbox(outbox).filter((entry) => entry.command === "pushed");
      return waiting.length === 0 ? undefined : "Board: who brought this work in is kept on this machine; the next board change sends it";
    },
  };
}
