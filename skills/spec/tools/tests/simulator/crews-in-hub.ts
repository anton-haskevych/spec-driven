import type { ClaimRow } from "../../claims/claim-row";
import { crewStore } from "../../crew/crew-store";
import type { CrewStore } from "../../crew/actions/worker-row";
import type { Crews, CrewRun, Worker } from "../../crew/rules/crews";
import type { Hub } from "../../hub/open";

// The same made-up computer on the real tables, so rules and tables can't drift apart.
export function crewsInHub(hub: Hub) {
  return ({ runs, workers = [] }: { runs: readonly CrewRun[]; workers?: readonly Worker[] }, claims: () => readonly ClaimRow[]): CrewStore => {
    // The computer keeps its claims itself, so they are written over the table's before every look.
    const rows = crewStore(hub);
    const withClaims = () => {
      hub.db.run("PRAGMA query_only = OFF");
      hub.db.run("DELETE FROM claims");
      for (const { project, spec, phase, session, person, machine, cwd, takenAt, sha } of claims()) hub.db.run(`INSERT INTO claims (project, spec, phase, session, person, machine, cwd, taken_at, remote_sha)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [project, spec, phase, session, person, machine, cwd, takenAt, sha ?? ""]);
      hub.db.run("PRAGMA query_only = ON");
      return rows;
    };
    const releasing = (read: Crews): Crews => ({ ...read, claims: read.claims.map((claim) => claims().some((each) => each.releasing && each.session === claim.session && each.phase === claim.phase) ? { ...claim, releasing: true } : claim) });
    const store: CrewStore = {
      read: () => releasing(withClaims().read()),
      change: (edit) => withClaims().change((crews) => { const seen = releasing(crews), after = edit(seen); return after.ok ? { ok: true, value: { ...after.value, claims: after.value.claims === seen.claims ? crews.claims : after.value.claims } } : after; }),
    };
    const saved = store.change((crews) => ({ ok: true, value: { ...crews, runs, workers } }));
    if (!saved.ok) throw Error(saved.reason);
    return store;
  };
}
