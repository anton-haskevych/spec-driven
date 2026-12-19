import type { Launcher } from "../workspaces/interrupted-launch";
import { isDeepStrictEqual } from "node:util";
import { fullCommit } from "../core/commit";
import { isRecord } from "../core/frontmatter";
import { checkoutPath, launchRequest, terminalWord } from "../launch/request";
import { sameSession, sameSource } from "../runtime/identity";
import type { SessionRef, SourceRef } from "../runtime/sessions";

export interface WorkerReservation {
  repository: string;
  run: string;
  generation: string;
  launchKey: string;
  dispatchedAt?: string;
  launcher?: Launcher;
  endedLaunchKey?: string;
  target: { kind: "execute" | "babysit"; spec: string; id: string };
  // An absent auto method always preserves the original review hold.
  checkout?: { admission?: string; bootstrap?: string; review?: string; shutdown?: string; progress?: string; branch: string; head: string; hold: boolean };
  heldPr?: { number: number; head: string; origin: string; base: string; baseHead?: string; auto?: "merge" | "squash"; deployGate?: string | null };
  slot: number;
  machine: string;
  user: string;
  source: SourceRef;
  cwd: string;
  revision: string;
}

export function bootstrapPin(r: WorkerReservation, session: SessionRef, inputDigest: string) {
  const { repository, run, generation, launchKey, target, cwd, checkout, machine, user, revision, source, slot } = r;
  return Bun.SHA256.hash(JSON.stringify([repository, run, generation, launchKey, target.kind, target.spec, target.id, cwd, checkout?.branch,
    checkout?.head, checkout?.progress, machine, user, revision, source.runtime, source.key, slot, session.id, inputDigest]), "hex");
}

export interface WorkerHandle {
  reservation: WorkerReservation;
  session: SessionRef;
  turn: string;
}

export interface StartingWorker {
  state: "starting" | "outcome-unknown";
  reservation: WorkerReservation;
  session?: SessionRef;
  backgroundId?: string;
  inputDigest?: string;
}

export interface WorkerControl {
  action: "interrupt" | "archive";
  id: string;
}

export type OwnedWorker = { handle: WorkerHandle } & (
  | { state: "owned" }
  | { state: "superseded"; pending?: WorkerControl }
  | { state: "stopping"; pending: WorkerControl & { action: "interrupt" } }
  | { state: "archive-pending"; pending: WorkerControl & { action: "archive" } }
  | { state: "control-outcome-unknown"; pending: WorkerControl }
);

export type LaunchProof =
  | { kind: "not-created"; reservation: WorkerReservation }
  | { kind: "created"; reservation: WorkerReservation; session: SessionRef; turn?: string };

type LaunchDecision =
  | { capacity: "release"; reason: "not-created" }
  | { capacity: "hold"; worker: StartingWorker | OwnedWorker };

function token(value: unknown): value is string {
  return typeof value === "string" && terminalWord(value) && value === value.trim();
}

export function validReservation(r: unknown): r is WorkerReservation {
  if (!isRecord(r) || !isRecord(r.target) || !isRecord(r.source)
    || (r.source.runtime !== "claude" && r.source.runtime !== "codex")) return false;
  const { kind, spec, id } = r.target;
  if ((kind !== "execute" && kind !== "babysit") || !token(spec) || !token(id)) return false;
  if (r.checkout !== undefined && (!isRecord(r.checkout) || !token(r.checkout.branch) || !token(r.checkout.head)
    || (r.checkout.review !== undefined && (!token(r.checkout.review) || !r.checkout.review.startsWith("relaunched for review ")))
    || (r.checkout.admission !== undefined && (typeof r.checkout.admission !== "string" || !/^[a-f0-9]{64}$/.test(r.checkout.admission)))
    || (r.checkout.bootstrap !== undefined && (typeof r.checkout.bootstrap !== "string" || !/^[a-f0-9]{64}$/.test(r.checkout.bootstrap)))
    || (r.checkout.shutdown !== undefined && (typeof r.checkout.shutdown !== "string" || !/^[a-f0-9]{64}$/.test(r.checkout.shutdown)))
    || (r.checkout.progress !== undefined && (typeof r.checkout.progress !== "string" || !/^[a-f0-9]{64}$/.test(r.checkout.progress)))
    || !fullCommit(r.checkout.head) || typeof r.checkout.hold !== "boolean")) return false;
  if (r.endedLaunchKey !== undefined && (r.source.runtime !== "claude" || r.endedLaunchKey !== r.launchKey)) return false;
  if (r.dispatchedAt !== undefined && (!token(r.dispatchedAt) || !Number.isFinite(Date.parse(r.dispatchedAt)))) return false;
  const pin = r.heldPr;
  if (pin !== undefined && (kind !== "babysit" || !isRecord(pin) || typeof pin.number !== "number"
    || !Number.isSafeInteger(pin.number) || pin.number < 1 || !token(pin.head) || !fullCommit(pin.head) || /^0+$/.test(pin.head)
    || !token(pin.origin) || !checkoutPath(pin.origin) || !token(pin.base)
    || (pin.baseHead !== undefined && (!token(pin.baseHead) || !fullCommit(pin.baseHead) || /^0+$/.test(pin.baseHead)))
    || (pin.auto !== undefined && (!pin.baseHead || pin.deployGate === undefined || (pin.auto !== "merge" && pin.auto !== "squash")))
    || (pin.deployGate != null && !token(pin.deployGate)))) return false;
  const request = launchRequest([kind, spec, id]);
  return request.ok && request.value.target === id && typeof r.slot === "number" && Number.isSafeInteger(r.slot) && r.slot > 0
    && [r.repository, r.run, r.generation, r.launchKey, r.machine, r.user, r.source.key].every(token)
    && typeof r.cwd === "string" && checkoutPath(r.cwd)
    && typeof r.revision === "string" && /^sha256:[a-f0-9]{64}$/.test(r.revision);
}

export function sameWorkerSession(saved: WorkerHandle, seen: WorkerHandle): boolean {
  return validReservation(saved.reservation) && isDeepStrictEqual(saved.reservation, seen.reservation)
    && sameSource(saved.reservation.source, saved.session.source)
    && token(saved.session.id) && sameSession(saved.session, seen.session)
    && token(saved.turn);
}

export function sameWorker(saved: WorkerHandle, seen: WorkerHandle): boolean {
  return sameWorkerSession(saved, seen) && saved.turn === seen.turn;
}

export function reconcileLaunch(saved: StartingWorker, proof?: LaunchProof): LaunchDecision {
  const { reservation, session } = saved;
  const unknown: StartingWorker = { ...saved, state: "outcome-unknown" };
  const hold = { capacity: "hold", worker: unknown } as const;
  if (!proof || !validReservation(reservation) || !isDeepStrictEqual(reservation, proof.reservation)) return hold;
  if (proof.kind === "not-created") return session ? hold : { capacity: "release", reason: "not-created" };
  if (!sameSource(reservation.source, proof.session.source) || !token(proof.session.id)
    || (session && !sameSession(session, proof.session))) return hold;

  const ref = { source: reservation.source, id: proof.session.id };
  if (!proof.turn || !token(proof.turn)) return { capacity: "hold", worker: { ...unknown, session: ref } };
  const handle = { reservation, session: ref, turn: proof.turn };
  return { capacity: "hold", worker: { state: "owned", handle } };
}
