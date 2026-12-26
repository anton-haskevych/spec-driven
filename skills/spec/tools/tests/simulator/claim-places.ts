import { isDeepStrictEqual } from "node:util";
import { take } from "../../crew/actions/tick";
import type { CrewStore } from "../../crew/actions/worker-row";
import { isClaimOn, isSession, occupies, sameWork, withWorker, type Crews, type Worker } from "../../crew/rules/crews";
import { claimed, enter, enterInstead, takenOver, type Entrant } from "../../crew/rules/entering";
import type { Admission } from "../../crew/rules/slots";
import { livenessOfWorker } from "../../crew/worker-liveness";
import type { FakeHosts, Session } from "./fake-hosts";

export const otherWorker = (crews: Crews, by: Entrant) =>
  crews.workers.find(worker => occupies(worker) && sameWork(worker, by) && !isSession(worker, by.session));

export function claimPlaces(store: CrewStore, hosts: FakeHosts, now: () => number) {
  function placed(session: Session, entered: Admission, displaced?: Worker) {
    if (entered.kind !== "admitted") return false;
    const worker = claimed(entered.worker, now());
    store.change(crews => ({ ok: true, value: withWorker(crews, worker) }));
    if (displaced) hosts.lostPlace(displaced);
    session.title = worker.title;
    delete session.pendingPhase;
    return true;
  }

  function complete(session: Session, by: Entrant, from: Worker, sha: string) {
    if (!session.pendingPhase) return;
    let displaced: Worker | undefined;
    const entered = take(store, crews => {
      const claim = crews.claims.find(row => isClaimOn(row, by));
      if (claim?.session !== by.session || claim.sha !== sha || claim.releasing) return { kind: "refused", reason: "the claim changed during takeover" };
      const last = crews.workers.find(worker => worker.id === from.id);
      if (last && !occupies(last)) return enter(crews, by, now());
      if (!isDeepStrictEqual(last, from)) return { kind: "refused", reason: "the worker changed during takeover" };
      displaced = from;
      return enterInstead(crews, takenOver(from, {}, now()), by, now());
    });
    placed(session, entered, displaced);
  }

  function request(session: Session, by: Entrant, acquire: () => boolean) {
    const crews = store.read();
    const claim = crews.claims.find(row => isClaimOn(row, by));
    if (claim && (claim.session !== by.session || claim.releasing)) return false;
    const entered = take(store, rows => enter(rows, by, now()));
    if (entered.kind === "admitted") return acquire() && placed(session, entered);
    if (!claim) return false;
    const from = otherWorker(crews, by);
    if (from?.state !== "started" || !from.session) return false;
    const seen = livenessOfWorker(from, hosts.readingOf(from.session), crews.claims, now());
    if (seen.kind !== "running") return false;
    const swapped = take(store, rows => enterInstead(rows, takenOver(from, {}, now()), by, now()));
    return placed(session, swapped, from);
  }

  return { complete, request };
}
