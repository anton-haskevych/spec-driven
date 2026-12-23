import type { ClaimRow } from "../../claims/release-rules";
import { crewStore } from "../../crew/crew-store";
import type { CrewStore } from "../../crew/actions/worker-row";
import type { CrewRun, Worker } from "../../crew/rules/crews";
import type { Hub } from "../../hub/open";

// The same made-up computer on the real tables, so rules and tables can't drift apart.
export function crewsInHub(hub: Hub) {
  return ({ runs, workers = [] }: { runs: readonly CrewRun[]; workers?: readonly Worker[] }, claims: () => readonly ClaimRow[]): CrewStore => {
    const store = crewStore(hub, claims);
    const saved = store.change((crews) => ({ ok: true, value: { ...crews, runs, workers } }));
    if (!saved.ok) throw Error(saved.reason);
    return store;
  };
}
