import { isDeepStrictEqual } from "node:util";
import { readIfPresent } from "../../../claims/atomic-file";
import { stateDirIn } from "../../../core/git";
import type { Result } from "../../../core/result";
import { sameSession } from "../../../runtime/identity";
import type { RuntimeId } from "../../../runtime/sessions";
import { legacyClaudeRef } from "../../../sessions/own";
import type { DecisionPorts } from "./intervention";
import { handleDecisions } from "./managed-decisions";
import { heldPrCheck, type CheckHeldPr } from "./held-pr-close-out";
import type { ManagedWorldSample } from "./managed-world";
import { inspectCrew, type CrewCheck, type CrewSelection } from "./managed-check";
import { reserveOnMachine } from "../../../crew/managed-run-capacity";
import { managedPicks, type ManagedOffer, type ManagedTickWorld } from "../../../crew/managed-tick-picks";
import { pendingDecisions, recordedAnswer } from "./managed-worker-question";
import { readWorkerReservations, type ReservationContext } from "../../../crew/reservations";
import { recoverWorkerLaunch } from "./simulated-reservations";
import { reservationDocument, reservationOf } from "../../../crew/reservations-document";
import { workerAuthority, type ReadAuthority, type WorkerAuthorityEvidence, type WorkerRun } from "../../../crew/worker-authority";
import type { WorkerObserver } from "./worker-control";
import { sameWorker, type WorkerHandle, type WorkerReservation } from "../../../crew/worker-ownership";
import type { LaunchProof } from "./launch-proof";

export interface ManagedTickContext extends Pick<ReservationContext, "projectDir" | "runner"> {
  expected: WorkerRun;
  sharedMachineDir: string;
}

export interface ManagedTickEvidence extends WorkerAuthorityEvidence {
  world: ManagedTickWorld;
  observation?: ManagedWorldSample;
  observerSources?: CrewSelection["observerSources"];
  selection?: NonNullable<WorkerAuthorityEvidence["selection"]> & { hold: boolean };
}

export type OwnedStartResult = Result<WorkerHandle> & { partialSession?: WorkerHandle["session"] };
type OwnedStart = (ctx: ManagedTickContext, reservation: WorkerReservation, hold: boolean) => Promise<OwnedStartResult>;

export interface ManagedTickPorts {
  read: ReadAuthority<ManagedTickEvidence>;
  observers?: readonly WorkerObserver[];
  decisions?: DecisionPorts;
  launch(reservation: WorkerReservation, hold: boolean): Promise<LaunchProof | undefined>;
  startOwned?: Partial<Record<RuntimeId, OwnedStart>>;
}

type Attempt =
  | { state: "refused"; target: WorkerReservation["target"]; reason: string }
  | { state: "unconfirmed"; reservation: WorkerReservation; reason: string; partialSession?: WorkerHandle["session"] }
  | { state: "not-created" | "owned" | "outcome-unknown"; reservation: WorkerReservation };

const CHANGED = { ok: false, reason: "crew selection changed" } as const;

export { consistent as consistentTickEvidence };

function consistent({ current, state, caps, world, legacy }: ManagedTickEvidence): boolean {
  const { run, otherRuns } = world;
  if (run.overseer !== undefined && !sameSession(legacyClaudeRef(run.overseer), current.owner.session)) return false;
  if (run.runner !== current.runner || (run.spec ?? null) !== current.spec || run.state !== state
    || !isDeepStrictEqual(run.caps, caps)) return false;
  const local = legacy.filter(job => job.repository === current.repository);
  const ours = local.filter(job => job.run === current.run);
  const others = local.filter(job => job.run !== current.run);
  const titles = (jobs: readonly { title: string }[]) => jobs.map(job => job.title).sort();
  return isDeepStrictEqual(titles(ours), titles(run.launched))
    && isDeepStrictEqual(titles(others), titles(otherRuns.flatMap(other => other.launched)));
}

export type ManagedCheckPorts = Pick<ManagedTickPorts, "read" | "observers">;

function context(
  { expected, runner, projectDir }: ManagedTickContext, ports: ManagedCheckPorts,
  select?: (offers: ManagedOffer[], evidence: ManagedTickEvidence) => Result<true>,
): ReservationContext {
  const { repository, run, generation } = expected;
  let exclusive: ManagedWorldSample["exclusive"];
  const refresh = workerAuthority(expected, ports.read, (evidence, capacity) => {
    exclusive = evidence.observation?.exclusive;
    if (!select) return { ok: true, value: true };
    if (!consistent(evidence)) return CHANGED;
    const text = readIfPresent(stateDirIn(repository, "crew", "reservations.json"));
    const workers = text === undefined ? [] : reservationDocument(text, repository);
    if (!workers) return { ok: false, reason: "unverified worker reservations" };
    const reserved = workers.map(reservationOf);
    for (const { handle: { reservation } } of ports.observers ?? []) {
      if (reservation.repository === repository && reservation.run === run
        && !reserved.some(row => isDeepStrictEqual(row, reservation))) {
        return { ok: false, reason: "observed crew reservation missing; reconcile before continuing" };
      }
    }
    const picks = managedPicks(evidence.world, capacity, reserved, expected.owner.machine);
    return picks.ok ? select(picks.value, evidence) : picks;
  });
  return { repository, run, generation, runner, projectDir, refresh, machineCurrent: () => !exclusive || exclusive.current() };
}

async function attempt(ctx: ManagedTickContext, ports: ManagedTickPorts, offer: ManagedOffer): Promise<Attempt> {
  const guarded = context(ctx, ports, (offers, { selection }) =>
    selection && selection.hold === offer.hold && selection.specOwner === offer.owner
      && offers.some(o => isDeepStrictEqual(o, offer)) ? { ok: true, value: true } : CHANGED);
  const saved = await reserveOnMachine(ctx.sharedMachineDir, guarded, offer.request);
  if (!saved.ok) return { state: "refused", target: offer.request.target, reason: saved.reason };
  const { reservation } = saved.value;
  const start = ports.startOwned?.[reservation.source.runtime];
  if (start) {
    const unconfirmed = { state: "unconfirmed", reservation,
      reason: "worker launch unconfirmed; retain the reservation and reconcile before continuing" } as const;
    try {
      const result = await start({ ...ctx, expected: structuredClone(ctx.expected) }, structuredClone(reservation), offer.hold);
      if (!result.ok) return { ...unconfirmed, reason: result.reason, partialSession: result.partialSession };
      return sameWorker(result.value, { ...result.value, reservation })
        ? { state: "owned", reservation } : unconfirmed;
    } catch { return unconfirmed; }
  }
  let proof: LaunchProof | undefined;
  try {
    proof = await ports.launch(structuredClone(reservation), offer.hold);
  } catch {
    proof = undefined;
  }
  const result = await recoverWorkerLaunch(context(ctx, ports), saved.value, proof);
  if (!result.ok) return { state: "unconfirmed", reservation, reason: result.reason };
  const decision = result.value;
  if (decision.capacity === "release") return { state: "not-created", reservation };
  return { state: decision.worker.state === "owned" ? "owned" : "outcome-unknown", reservation };
}

async function selection(ctx: ManagedTickContext, ports: ManagedCheckPorts) {
  let initial: CrewSelection | undefined;
  let checkPr: CheckHeldPr | undefined;
  const rows = await readWorkerReservations(context(ctx, ports, (offers, { world, state, observerSources = [], observation }) => {
    if (observation) checkPr = heldPrCheck(observation, ctx.runner);
    const { run, questions, held, reviews = [], noLaunch, authorizedOffers } = world;
    const blocked = !offers.length && (state !== "running" || !!noLaunch
      || [run.launched, run.unanswered, questions, held, authorizedOffers].some(rows => rows.length > 0));
    initial = structuredClone({ offers, reviews, blocked, state, observerSources,
      pendingDecisions: pendingDecisions(observation, questions) });
    return { ok: true, value: true };
  }));
  if (!rows.ok) return rows;
  if (!initial) return CHANGED;
  return { ok: true, value: { ...initial, rows: rows.value }, checkPr } as const;
}

export async function managedCheck(input: ManagedTickContext, ports: ManagedCheckPorts): Promise<Result<CrewCheck>> {
  const ctx = { ...input, expected: structuredClone(input.expected) };
  const before = await selection(ctx, ports);
  if (!before.ok) return before;
  const checked = new Map<WorkerHandle, ReturnType<CheckHeldPr>>();
  const check = await inspectCrew(ctx.expected, before.value, ports.observers, handle => {
    const verdict = before.checkPr?.(handle);
    checked.set(handle, verdict);
    return verdict;
  });
  if (ports.observers?.length && before.value.rows.length) {
    const after = await selection(ctx, ports);
    if (!after.ok) return after;
    if (!isDeepStrictEqual(before.value, after.value)) return CHANGED;
    for (const [handle, verdict] of checked) {
      if (!isDeepStrictEqual(verdict, after.checkPr?.(handle))) return CHANGED;
    }
  }
  return { ok: true, value: check };
}

export async function checkWorkerAnswer(input: ManagedTickContext, ports: ManagedCheckPorts, prior: CrewCheck["workers"][number]) {
  const stale = { ok: false, capacity: "hold", reason: "Verify the original registered worker and board decision. Keep the reservation." } as const;
  const held = structuredClone(prior);
  if (held.kind === "reconcile" || !held.question?.preview || held.worker.state !== "owned") return stale;
  const { handle } = held.worker;
  const { question } = held;
  let version: string | undefined;
  const result = await managedCheck(input, {
    observers: ports.observers,
    async read(...args) {
      const fresh = await ports.read(...args);
      if (!fresh.ok || !fresh.value.observation) return stale;
      const current = recordedAnswer(fresh.value.observation, handle, question);
      if (!current || (version && version !== current)) return stale;
      version = current;
      return fresh;
    },
  });
  if (!result.ok || !version || !result.value.workers.some(row => row.kind !== "reconcile"
    && sameWorker(handle, row.worker.handle) && !row.question
    && !(row.kind === "attention" && ["ownership unverified", "activity unknown"].includes(row.reason)))) return stale;
  return { ok: true, value: { kind: "answer-recorded", capacity: "hold", spec: question.spec, phase: question.phase,
    id: question.id, version, check: result.value } } as const;
}

export async function managedTick(input: ManagedTickContext, ports: ManagedTickPorts) {
  const ctx = { ...input, expected: structuredClone(input.expected) };
  const snapshot = await managedCheck(ctx, ports);
  if (!snapshot.ok) return snapshot;
  const attempts: Attempt[] = [];
  for (const offer of snapshot.value.offers) {
    const outcome = await attempt(ctx, ports, offer);
    attempts.push(outcome);
    if (outcome.state === "unconfirmed") break;
  }
  const decisions = ports.decisions && await handleDecisions(ctx, { ...ports, decisions: ports.decisions }, snapshot.value);
  return { ok: true, value: attempts, check: snapshot.value, ...(decisions && { decisions }) } as const;
}
