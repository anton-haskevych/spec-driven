import type { Git } from "../core/git";
import { bookkeeping } from "../hub/change";
import type { Hub } from "../hub/open";
import { tellHub } from "../workspaces/clone-hub";
import { stepTo, storedTip, storeStep, TIP_MOVED, type RecordHistory } from "./confirmed";
import { gitHistory } from "./git-history";
import type { RecordPort } from "./ref";

const TRIES = 3;

// A change this clone just pushed shows at once. A project no round has read yet is left to its first round.
export function confirmWrite(git: Git, blobs: Pick<RecordPort, "blobIdsByPath" | "readBlobs">, tip: string, began: number): void {
  tellHub(git, (hub, project) => storeWrite(hub, project, gitHistory(git, blobs), tip, began));
}

// `began`: when the write started. The remote had everything older than that, and the push landed on top of it.
export function storeWrite(hub: Hub, project: string, history: RecordHistory, tip: string, began: number): void {
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const from = storedTip(hub, project);
    if (!from.ok || from.value === undefined) return;
    const move = stepTo(history, project, from.value, tip, false);
    if (!move.ok || move.value === "older") return;
    const stored = move.value === "same" ? { ok: true as const } : storeStep(hub, project, move.value);
    if (stored.ok) bookkeeping.markRead(hub, project, { record: began });
    if (stored.ok || stored.reason !== TIP_MOVED) return;
  }
}
