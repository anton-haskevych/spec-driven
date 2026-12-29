import { ghClient, prLookup } from "../../pr/gh";
import { loadBoardInputs } from "../../board/load";
import type { CrewDeps } from "../../crew/deps";
import { bringUpToDate } from "../../sync/bring-up-to-date";
import { ownSessionId } from "../../sessions/own";
import type { ObserveBoard, TickBoards } from "./tick-world";
import { selectionWorld } from "./tick-ports";

// The folder of a new worker takes a while, and the remote is asked again after it. A session that is asking already can take
// as long as its lease.
const PATIENCE_MS = 45_000;

export function boardObserver(root: string, deps: CrewDeps): ObserveBoard {
  return deps.observeBoard ?? (async (after, refresh) => {
    const now = () => deps.now().getTime();
    const current = await bringUpToDate(root, deps, { now, ...(refresh && { every: 0 }), ...(after !== undefined && { after, patience: PATIENCE_MS }) });
    if (refresh && !current) return { ok: false, reason: "cannot refresh the board after the release step" };
    if (after !== undefined && !current) return { ok: false, reason: "nobody could read the remote since it was picked" };
    return loadBoardInputs(root, { local: false, ownSessionId: ownSessionId(deps.env) }, deps, deps.now());
  });
}

export function crewBoards(root: string, deps: CrewDeps): Required<TickBoards> & { observe: ObserveBoard } {
  const observe = boardObserver(root, deps);
  return {
    observe,
    async world(_spec, refresh) {
      const inputs = await observe(undefined, refresh);
      if (!inputs.ok) return inputs;
      return { ok: true, value: selectionWorld(inputs.value, deps.now()) };
    },
    lookup: branch => prLookup(ghClient(root, deps.runner), branch),
  };
}
