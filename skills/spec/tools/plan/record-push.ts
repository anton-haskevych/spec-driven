import type { PushWatch } from "../publish/push-watch";
import { branchPushPlan, type BranchPushIntent } from "./ops/branch-push";
import { saveChangeOf, type RecordWorld } from "./record-send";

export interface PushRecorder {
  watch: PushWatch;
  // Once the push is answered.
  send(): Promise<void>;
}

// Saved before the push: after a crash or a lost reply nothing is left to push, and the old tip is gone. One whose push
// never landed is harmless, because the chain is read back from the branch's tip.
export function pushRecorder(world: RecordWorld, branch: Omit<BranchPushIntent, "from" | "to">): PushRecorder {
  const saved = new Map<string, number>(), senders: (() => void | Promise<void>)[] = [];
  const key = (from: string, to: string) => `${from} ${to}`;
  return {
    watch: {
      before(from, to) {
        const args: BranchPushIntent = { ...branch, from, to };
        const written = saveChangeOf(world, "pushed", args, branchPushPlan(args));
        if (written?.kind !== "saved") return;
        saved.set(key(from, to), written.id);
        if (written.send) senders.push(written.send);
      },
      refused(from, to) {
        const id = saved.get(key(from, to));
        if (id !== undefined) world.changes?.giveUp(id);
      },
    },
    async send() {
      for (const send of senders) await send();
    },
  };
}
