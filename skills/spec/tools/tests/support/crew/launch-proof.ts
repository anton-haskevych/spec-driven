import { isDeepStrictEqual } from "node:util";
import { terminalWord } from "../../../launch/request";
import { sameSession, sameSource } from "../../../runtime/identity";
import type { SessionRef } from "../../../runtime/sessions";
import { validReservation, type OwnedWorker, type StartingWorker, type WorkerReservation } from "../../../crew/worker-ownership";

export type LaunchProof =
  | { kind: "not-created"; reservation: WorkerReservation }
  | { kind: "created"; reservation: WorkerReservation; session: SessionRef; turn?: string };

type LaunchDecision =
  | { capacity: "release"; reason: "not-created" }
  | { capacity: "hold"; worker: StartingWorker | OwnedWorker };

const token = (value: string) => terminalWord(value) && value === value.trim();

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
