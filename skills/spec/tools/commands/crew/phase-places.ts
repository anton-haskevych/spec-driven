import type { Entering, PhasePlaces, TabPlaces } from "../../claims/phase-places";
import type { Claim } from "../../claims/store";
import type { Result } from "../../core/result";
import { lookAfterAll, take } from "../../crew/actions/tick";
import { workerRow } from "../../crew/actions/worker-row";
import { claimantOf, claimedWork } from "../../crew/claimant";
import type { CrewDeps } from "../../crew/deps";
import type { ProjectCrews } from "../../crew/project-crews";
import { isSession, occupies, sameWork, type Crews, type Work, type Worker } from "../../crew/rules/crews";
import { claimed, enter, givesBack, isTheirs, type Entrant } from "../../crew/rules/entering";
import { openTab, withoutClaim, type Admission } from "../../crew/rules/slots";
import { withdrawn } from "../../crew/rules/worker-life";
import { launchTitle } from "../../launch/title";
import { callerContext } from "../../runtime/caller-context";
import { appOf } from "../../runtime/identity";
import { describeLiveness, type Liveness } from "../../runtime/liveness";
import { ownSessionId } from "../../sessions/own";
import { crewWorkers } from "./crew-workers";

// The places of people's sessions and tabs in the hub, for `claim take`, `claim release` and `launch`.

type Who = Pick<Entering, "spec" | "phase" | "session">;
const DONE = { ok: true, value: undefined } as const;

export function placesInHub(crews: ProjectCrews, root: string, deps: CrewDeps): PhasePlaces {
  const { store, project } = crews;
  const { judge, askTwice, workers } = asking(crews, root, deps);
  const now = () => workers.now();

  // The row of this session on this phase, also of one that ended.
  const rowOf = (rows: Crews, { spec, phase, session }: Who) => rows.workers.findLast((worker) => sameWork(worker, claimedWork(project, { spec, phase })) && isSession(worker, session));

  function change(who: Who, edit: (worker: Worker) => Result<Worker>): Result<void> {
    const worker = rowOf(store.read(), who);
    if (!worker) return DONE;
    const to = edit(worker);
    const refused = to.ok ? workerRow(store, who.session, worker.id).save(worker, to.value) : to.reason;
    return refused === undefined ? DONE : { ok: false, reason: refused };
  }

  return {
    judge,
    async enter(who) {
      const by = entrantOf(who, project, deps);
      // A person's babysitter takes no slot and gets no row.
      if (by.kind === "babysit" && !rowOf(store.read(), who) && !store.read().workers.some((worker) => occupies(worker) && sameWork(worker, by))) return DONE;
      const isKnown = store.read().workers.some((worker) => occupies(worker) && sameWork(worker, by) && isTheirs(worker, by));
      if (crews.heldUp !== undefined && !isKnown) return { ok: false, reason: crews.heldUp };
      const answer = await askTwice(by, (rows) => enter(rows, by, now()));
      return answer.ok ? DONE : answer;
    },
    claimed: (who) => change(who, (worker) => ({ ok: true, value: claimed(worker, now()) })),
    async leave(session, spec, phases) {
      // A crew closes its own workers.
      const isTheirs = (worker: Worker | undefined) => worker?.run === undefined && worker?.state === "started";
      return phases.map((phase) => ({ spec, phase, session })).every((who) => !isTheirs(rowOf(store.read(), who)) || change(who, (worker) => givesBack(worker, now())).ok);
    },
  };
}

export function tabsInHub(crews: ProjectCrews, root: string, deps: CrewDeps): TabPlaces {
  const { store, project } = crews;
  return {
    async open(spec, phase) {
      if (crews.heldUp !== undefined) return { ok: false, reason: crews.heldUp };
      const { judge, askTwice, workers } = asking(crews, root, deps);
      const work = claimedWork(project, { spec, phase });
      const tab = { id: crypto.randomUUID(), ...work, host: "claude" as const, title: launchTitle(spec, work.kind, work.target) };
      const claim = store.read().claims.find((each) => each.project === project && each.spec === spec && each.phase === phase);
      // Whoever opens there takes the claim of a session that ended over.
      const left = claim && (await judge([{ spec, phase, sessionId: claim.session, workspace: claim.cwd }])).get(claim.session)?.kind === "ended";
      const ask = (rows: Crews) => openTab(rows, tab, workers.now());
      const answer = await askTwice(work, (rows) => left ? withoutClaim(rows, work, ask) : ask(rows));
      if (!answer.ok) return answer;
      const row = workerRow(store, ownSessionId(deps.env) ?? "", answer.value.id);
      const save = (edit: (worker: Worker) => Worker) => { const now = row.read(); return now && row.save(now, edit(now)); };
      return { ok: true, value: {
        async placedIn(cwd, branch) {
          const refused = save((worker) => ({ ...worker, cwd, ...(branch && { branch }) }));
          return refused === undefined ? { ok: true, value: {} } : { ok: false, reason: refused };
        },
        async giveUp(why) {
          const refused = save((worker) => withdrawn(worker, why, workers.now()));
          return refused === undefined ? undefined : ` · its slot is kept for ten minutes (${refused})`;
        },
      } };
    },
  };
}

function asking(crews: ProjectCrews, root: string, deps: CrewDeps) {
  const { store, project } = crews;
  const workers = crewWorkers(crews, root, deps);
  return {
    workers,
    async judge(claims: readonly Pick<Claim, "spec" | "phase" | "sessionId" | "workspace">[]) {
      const rows = store.read().workers;
      const known = new Map<string, Liveness>();
      for (const claim of claims) known.set(claim.sessionId, await workers.liveness(claimantOf(rows, project, claim)));
      return known;
    },
    // Somebody who ended may be in the way, and nobody has noticed yet.
    async askTwice(work: Work & Pick<Worker, "session">, ask: (rows: Crews) => Admission): Promise<Result<Worker>> {
      let answer = take(store, ask);
      if (answer.kind === "refused") {
        await lookAfterAll({ store, by: work.session ?? "", workers });
        answer = take(store, ask);
      }
      return answer.kind === "admitted" ? { ok: true, value: answer.worker } : { ok: false, reason: answer.reason + whoIsThere(work) };
    },
  };

  function whoIsThere(work: Work & Pick<Worker, "session">): string {
    const there = store.read().workers.find((worker) => occupies(worker) && sameWork(worker, work) && (work.session === undefined || !isSession(worker, work.session)));
    const seen = there && workers.seen.get(there.id);
    return there?.session ? `: session ${there.session}${there.cwd ? ` in ${there.cwd}` : ""}${seen ? ` ${describeLiveness(seen.liveness)}` : ""}` : "";
  }
}

function entrantOf({ spec, phase, session, name, turn, cwd, branch }: Entering, project: string, { claudeHome }: CrewDeps): Entrant {
  const work = claimedWork(project, { spec, phase });
  const host = appOf(session);
  return { id: crypto.randomUUID(), ...work, host, title: launchTitle(spec, work.kind, work.target), session, cwd, claimIsFree: true,
    ...(branch && { branch }), ...(name && { listedAs: name }), ...(turn && { turn }), ...(host === "claude" && { launch: { home: claudeHome } }), ...(callerContext()?.crew && { ofCrew: true }) };
}
