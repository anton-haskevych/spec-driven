import { ghClient, prLookup } from "../../pr/gh";
import { loadBoardInputs } from "../../board/load";
import type { CrewDeps } from "../../crew/deps";
import { bringUpToDate, readFoldersBehind } from "../../sync/bring-up-to-date";
import { ownSessionId } from "../../sessions/own";
import type { ObserveBoard, TickBoards } from "./tick-world";
import { selectionWorld } from "./tick-ports";

// The folder of a new worker takes a while, and the remote is asked again after it. A session that is asking already can take
// as long as its lease.
const PATIENCE_MS = 45_000;

export function boardObserver(root: string, deps: CrewDeps): ObserveBoard {
  const read: ObserveBoard = async ({ after, refresh, spec, readNow }) => {
    if (deps.observeBoard) return deps.observeBoard(after);
    const now = () => deps.now().getTime();
    const current = await bringUpToDate(root, deps, { now, ...(refresh && { every: 0 }), ...(after !== undefined && { after, patience: PATIENCE_MS }) });
    if (refresh && !current) return { ok: false, reason: "cannot refresh the board after the release step" };
    if (after !== undefined && !current) return { ok: false, reason: "nobody could read the remote since it was picked" };
    try {
      return await loadBoardInputs(root, { local: false, names: spec ? [spec] : [], readNow, ownSessionId: ownSessionId(deps.env) }, deps, deps.now());
    } finally {
      if (readNow !== "all") readFoldersBehind(root, deps, now());
    }
  };
  const pending = new Map<string, { after?: number; result: ReturnType<ObserveBoard> }>();
  return async (asked) => {
    const { after, refresh, spec = "", readNow } = asked, key = `${readNow} ${spec}`, active = pending.get(key);
    if (!refresh && active && (after === undefined || (active.after !== undefined && active.after >= after))) return active.result;
    const result = read(asked);
    pending.set(key, { after, result });
    try { return await result; }
    finally { if (pending.get(key)?.result === result) pending.delete(key); }
  };
}

export function crewBoards(root: string, deps: CrewDeps): Required<TickBoards> & { observe: ObserveBoard } {
  const observe = boardObserver(root, deps);
  return {
    observe,
    async world(spec, refresh) {
      const inputs = await observe({ refresh, spec, readNow: "nothing" });
      if (!inputs.ok) return inputs;
      return { ok: true, value: selectionWorld(inputs.value, deps.now()) };
    },
    lookup: branch => prLookup(ghClient(root, deps.runner), branch),
  };
}
