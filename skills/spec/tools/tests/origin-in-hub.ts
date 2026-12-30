import type { Hub } from "../hub/open";
import { bookkeeping } from "../hub/change";
import { storeRemoteRefs } from "../sync/remote-refs";
import { valueOf } from "./hub-fixture";

// What a round found on origin besides the board.
export function listOrigin(hub: Hub, project: string, refs: Record<string, string>, at: number): void {
  const lease = valueOf(bookkeeping.takeLease(hub, "sync", "test", at, 1_000))!;
  valueOf(storeRemoteRefs(hub, project, new Map(Object.entries(refs)), at, lease));
  valueOf(bookkeeping.giveBackLease(hub, lease));
}
