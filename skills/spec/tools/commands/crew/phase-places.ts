import type { Entering, PhasePlaces } from "../../claims/phase-places";
import type { Claim } from "../../claims/store";
import type { Result } from "../../core/result";
import { lookAfterAll, take } from "../../crew/actions/tick";
import { claimantOf, claimedWork } from "../../crew/claimant";
import type { CrewDeps } from "../../crew/deps";
import type { ProjectCrews } from "../../crew/project-crews";
import { isSession, occupies, sameWork, type Crews, type Worker } from "../../crew/rules/crews";
import { claimed, enter, givesBack, type Entrant } from "../../crew/rules/entering";
import { changeWorker } from "../../crew/rules/worker-life";
import { launchTitle } from "../../launch/title";
import { callerContext } from "../../runtime/caller-context";
import { appOf } from "../../runtime/identity";
import { describeLiveness } from "../../runtime/liveness";
import { crewWorkers } from "./crew-workers";

const unused = () => { throw Error("a session that takes its phase starts nobody"); };

// The places of sessions in the hub, for `claim take` and `claim release`.
export function placesInHub(crews: ProjectCrews, root: string, deps: CrewDeps): PhasePlaces {
  const { store, project } = crews;
  const workers = crewWorkers(crews, root, deps, { toldTo: unused, objection: unused });
  const now = () => workers.now();

  // The one it has, or had until it stopped.
  const placeOf = (rows: Crews, who: Pick<Entering, "spec" | "phase" | "session">) =>
    rows.workers.findLast((worker) => sameWork(worker, claimedWork(project, who)) && isSession(worker, who.session));

  function change(who: Pick<Entering, "spec" | "phase" | "session">, edit: (worker: Worker) => Result<Worker>): Result<void> {
    const saved = store.change((rows) => {
      const worker = placeOf(rows, who);
      const to = worker ? edit(worker) : { ok: false as const, reason: "it has no place here" };
      return worker && to.ok ? changeWorker(rows, who.session, worker, to.value) : to.ok ? { ok: true, value: rows } : to;
    });
    return saved.ok ? { ok: true, value: undefined } : saved;
  }

  return {
    async judge(claims: readonly Claim[]) {
      const rows = store.read().workers;
      const known = new Map();
      for (const claim of claims) known.set(claim.sessionId, await workers.liveness(claimantOf(rows, project, claim)));
      return known;
    },
    async enter(who) {
      const by = entrantOf(who, project, deps);
      // A person's babysitter takes no slot and has no place.
      if (by.kind === "babysit" && !store.read().workers.some((worker) => sameWork(worker, by) && (occupies(worker) || isSession(worker, by.session)))) return { ok: true, value: undefined };
      const ask = () => take(store, (rows) => enter(rows, by, now()));
      let answer = ask();
      if (answer.kind === "refused") {
        // Somebody who ended may be in the way, and nobody has noticed yet.
        await lookAfterAll({ store, by: who.session, workers });
        answer = ask();
      }
      return answer.kind === "admitted" ? { ok: true, value: undefined } : { ok: false, reason: answer.reason + whoIsThere(by) };
    },
    claimed: (who) => placeOf(store.read(), who) ? change(who, (worker) => ({ ok: true, value: claimed(worker, now()) })) : { ok: true, value: undefined },
    async leave(session, spec, phases) {
      return phases.every((phase) => {
        const who = { spec, phase, session };
        const worker = placeOf(store.read(), who);
        // A crew closes its own workers.
        return !worker || worker.run !== undefined || !occupies(worker) || change(who, (row) => givesBack(row, now())).ok;
      });
    },
  };

  function whoIsThere(by: Entrant): string {
    const there = store.read().workers.find((worker) => occupies(worker) && !isSession(worker, by.session) && sameWork(worker, by));
    const seen = there && workers.seen.get(there.id);
    return there?.session ? `: session ${there.session}${there.cwd ? ` in ${there.cwd}` : ""}${seen ? ` ${describeLiveness(seen.liveness)}` : ""}` : "";
  }
}

function entrantOf({ spec, phase, session, name, cwd, branch }: Entering, project: string, { claudeHome }: CrewDeps): Entrant {
  const work = claimedWork(project, { spec, phase });
  const host = appOf(session);
  return { id: crypto.randomUUID(), ...work, host, title: launchTitle(spec, work.kind, work.target), session, cwd, claimIsFree: true,
    ...(branch && { branch }), ...(name && { listedAs: name }), ...(host === "claude" && { launch: { home: claudeHome } }), ...(callerContext()?.crew && { ofCrew: true }) };
}
