import { sameSession, sameSource } from "../../../runtime/identity";
import type { CheckHeldPr } from "./held-pr-close-out";
import type { ManagedOffer, ManagedTickWorld } from "../../../crew/managed-tick-picks";
import { decisionFor, type QuestionCandidate, type WorkerQuestion } from "./managed-worker-question";
import type { ReservedWorker } from "../../../crew/reservations-document";
import type { WorkerAuthorityEvidence, WorkerRun } from "../../../crew/worker-authority";
import { checkOwnedWorker, type WorkerObserver } from "./worker-control";
import { sameWorker, type WorkerReservation } from "../../../crew/worker-ownership";
import type { WorkerDecision } from "../../../crew/worker-reconcile";

export interface CrewSelection {
  observerSources: readonly Pick<WorkerReservation, "source" | "revision">[];
  pendingDecisions: readonly QuestionCandidate[];
  offers: ManagedOffer[];
  reviews: NonNullable<ManagedTickWorld["reviews"]>;
  state: WorkerAuthorityEvidence["state"];
  blocked: boolean;
}

type Check = (Extract<WorkerDecision, { kind: "attention" | "wait" | "close-out" }> & { question?: WorkerQuestion })
  | { kind: "reconcile"; capacity: "hold"; worker: ReservedWorker };

export interface CrewCheck extends Omit<CrewSelection, "observerSources" | "pendingDecisions"> {
  kind: "idle" | "blocked" | "ready" | "review" | Check["kind"];
  workers: Check[];
}

async function inspect(run: WorkerRun, worker: ReservedWorker, sources: CrewSelection["observerSources"],
  observers: readonly WorkerObserver[], checkPr?: CheckHeldPr): Promise<Check> {
  const lost = { kind: "reconcile", capacity: "hold", worker } as const;
  if (worker.state !== "owned") return lost;
  const { handle } = worker;
  const { machine, user, target } = handle.reservation;
  if (machine !== run.owner.machine || user !== run.owner.user || sameSession(handle.session, run.owner.session)
    || (run.spec !== null && target.spec !== run.spec)) return lost;
  const installed = sources.filter(i => sameSource(i.source, handle.session.source));
  if (installed.length !== 1 || installed[0]?.revision !== handle.reservation.revision) return lost;
  const matches = observers.filter(port => sameWorker(handle, port.handle));
  const [port] = matches;
  if (!port || matches.length !== 1) return lost;
  const decision = await checkOwnedWorker(worker, port, checkPr).catch(() => lost);
  if (decision.kind === "control" || decision.kind === "closed") return lost;
  return decision;
}

function status(selection: CrewSelection, workers: Check[]): CrewCheck["kind"] {
  if (workers.some(w => w.kind === "reconcile")) return "reconcile";
  if (workers.some(w => w.kind === "attention" || (w.kind === "close-out" && w.question))) return "attention";
  if (workers.some(w => w.kind === "close-out" && w.verdict.kind !== "waiting")) return "close-out";
  if (selection.reviews.length) return "review";
  if (selection.offers.length) return "ready";
  if (workers.length) return "wait";
  return selection.blocked ? "blocked" : "idle";
}

export async function inspectCrew(run: WorkerRun, sample: CrewSelection & { rows: ReservedWorker[] },
  observers: readonly WorkerObserver[] = [], checkPr?: CheckHeldPr): Promise<CrewCheck> {
  const { rows, observerSources, pendingDecisions, ...selection } = sample;
  const workers = await Promise.all(rows.map(async worker => {
    const result = await inspect(run, worker, observerSources, observers, checkPr);
    const needsInput = result.kind === "attention" && result.worker.state === "owned"
      && ["input", "approval", "process cleanup unverified", "missing owned completion evidence"].includes(result.reason);
    if (needsInput || (result.kind === "close-out" && result.verdict.kind === "missing")) {
      const question = decisionFor(result.worker.handle, pendingDecisions);
      if (question) return { ...result, question };
    }
    return result;
  }));
  return { ...selection, kind: status(sample, workers), workers };
}
