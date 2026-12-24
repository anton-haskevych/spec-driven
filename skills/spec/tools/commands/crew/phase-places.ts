import { isDeepStrictEqual } from "node:util";
import type { Entering, PhasePlaces, TabPlaces } from "../../claims/phase-places";
import type { Result } from "../../core/result";
import { lookAfterAll, take } from "../../crew/actions/tick";
import { workerRow } from "../../crew/actions/worker-row";
import { judgeClaims } from "../../crew/claim-evidence";
import { claimedWork } from "../../crew/claimant";
import type { CrewDeps } from "../../crew/deps";
import { traitsOf } from "../../crew/host-traits";
import type { ProjectCrews } from "../../crew/project-crews";
import { isSession, occupies, sameWork, type Crews, type Work, type Worker } from "../../crew/rules/crews";
import { claimed, enter, enterInstead, givesBack, isTheirs, takenOver, type Entrant } from "../../crew/rules/entering";
import { openTab, withoutClaim, type Admission } from "../../crew/rules/slots";
import { giveUpStep, withdrawn } from "../../crew/rules/worker-life";
import { launchTitle } from "../../launch/title";
import { appOf } from "../../runtime/identity";
import { describeLiveness } from "../../runtime/liveness";
import { ownSessionId } from "../../sessions/own";
import { crewWorkers } from "./crew-workers";

// The places of people's sessions and tabs in the hub, for `claim take`, `claim release` and `launch`.

type Who = Pick<Entering, "spec" | "phase" | "session">;
const DONE = { ok: true, value: undefined } as const;

export function placesInHub(crews: ProjectCrews, root: string, deps: CrewDeps): PhasePlaces {
  const { store, project } = crews;
  const { judge, askTwice, workers } = asking(crews, root, deps);
  const now = () => workers.now();

  // Whoever is on the phase that is taken over, and what becomes of its row once the claim has changed hands.
  let leaving: { from: Worker; to: Worker; by: Entrant } | undefined;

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
      const from = answer.ok || !who.takesOver ? undefined : store.read().workers.find((worker) => occupies(worker) && sameWork(worker, by));
      if (!from || from.state !== "started" || workers.seen.get(from.id)?.liveness.kind !== "running") return answer.ok ? DONE : answer;
      const to = takenOver(from, from.run === undefined ? {} : await workers.measure(from), now());
      const may = enterInstead(store.read(), to, by, now());
      if (may.kind !== "admitted") return { ok: false, reason: may.reason };
      leaving = { from, to, by };
      return DONE;
    },
    claimed(who) {
      const swap = leaving;
      const swapped = swap && take(store, (rows) => {
        const last = rows.workers.find(({ id }) => id === swap.from.id);
        // It ended by itself meanwhile.
        if (last && !occupies(last)) return enter(rows, swap.by, now());
        return isDeepStrictEqual(last, swap.from) ? enterInstead(rows, swap.to, swap.by, now()) : { kind: "refused", reason: "somebody changed the row of its last worker meanwhile" };
      });
      return swapped && swapped.kind !== "admitted" ? { ok: false, reason: swapped.reason } : change(who, (worker) => ({ ok: true, value: claimed(worker, now()) }));
    },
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
      const work = claimedWork(project, { spec, phase }), asks = ownSessionId(deps.env);
      const tab = { id: crypto.randomUUID(), ...work, host: asks === undefined ? "claude" as const : appOf(asks), title: launchTitle(spec, work.kind, work.target) };
      const claim = store.read().claims.find((each) => each.project === project && each.spec === spec && each.phase === phase);
      // Whoever opens there takes the claim of a session that ended over.
      const left = claim && (await judge([{ spec, phase, sessionId: claim.session, workspace: claim.cwd }])).get(claim.session)?.kind === "ended";
      const ask = (rows: Crews) => openTab(rows, tab, workers.now());
      const answer = await askTwice(work, (rows) => left ? withoutClaim(rows, work, ask) : ask(rows));
      if (!answer.ok) return answer;
      const row = workerRow(store, asks ?? "", answer.value.id);
      const save = (edit: (worker: Worker) => Worker) => { const now = row.read(); return now && row.save(now, edit(now)); };
      return { ok: true, value: {
        async placedIn(cwd, branch) {
          const refused = save((worker) => ({ ...worker, cwd, ...(branch && { branch }) }));
          return refused === undefined ? DONE : { ok: false, reason: refused };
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
  const { store } = crews;
  const workers = crewWorkers(crews, root, deps);
  return {
    workers,
    judge: (claims: Parameters<typeof judgeClaims>[1]) => judgeClaims(crews, claims, (worker) => workers.liveness(worker)),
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
    if (!there) return "";
    if (!there.session) return ": it is just starting. Try again in a few minutes";
    const says = seen && ` ${describeLiveness(seen.liveness)}${seen.liveness.kind === "unknown" && !seen.liveness.starting ? `. ${giveUpStep(there)}` : ""}`;
    return `: session ${there.session}${there.cwd ? ` in ${there.cwd}` : ""}${says ?? ""}`;
  }
}

function entrantOf({ spec, phase, session, name, turn, cwd, branch }: Entering, project: string, { claudeHome }: CrewDeps): Entrant {
  const work = claimedWork(project, { spec, phase });
  const host = appOf(session);
  return { id: crypto.randomUUID(), ...work, host, title: launchTitle(spec, work.kind, work.target), session, cwd, claimIsFree: true,
    ...(branch && { branch }), ...(name && { listedAs: name }), ...(turn && { turn }), ...(traitsOf({ host }).hasFolders && { launch: { home: claudeHome } }) };
}
