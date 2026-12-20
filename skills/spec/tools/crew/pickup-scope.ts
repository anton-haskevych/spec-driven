import { otherSpec } from "./spec-scope";
import { allowsEdit } from "./edit-scope";
import { editDetails } from "../workspaces/edit-marker";
import { realpathSync } from "node:fs";
import { parseJson } from "../core/json";
import { launchRequest } from "../launch/request";
import type { LeaseOverlap } from "../workspaces/coordination";
import { readReservations } from "./machine-participants";
import { reservationOf, targetKey, type ReservedWorker } from "./reservations-document";
import type { WorkerReservation } from "./worker-ownership";

type Target = WorkerReservation["target"];

function independent(worker: WorkerReservation, target: Target, cwd?: string) {
  return worker.target.kind === "execute" && targetKey(worker.target) !== targetKey(target)
    && (!cwd || (realpathSync.native(cwd) === cwd && cwd !== worker.cwd))
    && realpathSync.native(worker.cwd) === worker.cwd;
}

function fingerprint(row: ReservedWorker) {
  return "pickup:" + Bun.CryptoHasher.hash("sha256", JSON.stringify(row), "hex");
}

export function pickupScope(row: ReservedWorker): LeaseOverlap {
  const worker = reservationOf(row);
  return {
    scope: fingerprint(row),
    permits(other) {
      const tuple = parseJson(other);
      if (!Array.isArray(tuple) || JSON.stringify(tuple) !== other || tuple.length !== 4) return false;
      const [repository, spec, id, cwd] = tuple;
      if (repository !== worker.repository || typeof spec !== "string" || typeof id !== "string"
        || !(cwd === null || (typeof cwd === "string" && cwd))) return false;
      const request = launchRequest(["execute", spec, id]);
      return request.ok && request.value.target === id && independent(worker, { kind: "execute", spec, id }, cwd ?? undefined);
    },
  };
}

function otherPreparation(other: string, repository: string, target: Target) {
  const tuple = parseJson(other);
  if (!Array.isArray(tuple) || tuple.length !== 4 || JSON.stringify(tuple) !== other) return false;
  const [common, spec, id, tree] = tuple;
  if (common !== repository || tree !== null || typeof spec !== "string" || typeof id !== "string") return false;
  const request = launchRequest(["execute", spec, id]);
  return request.ok && request.value.target === id && targetKey({ kind: "execute", spec, id }) !== targetKey(target);
}

export function preparationScope(repository: string, target: Target): LeaseOverlap | undefined {
  const launch = launchScope(repository, target);
  if (!launch) return;
  return { scope: "prepare:" + launch.scope, permits: other => otherPreparation(other, repository, target) };
}

export type ReservationAccess = "launch" | "withdraw" | "receipt";

export function launchScope(repository: string, target: Target, cwd?: string, access: ReservationAccess = "launch"): LeaseOverlap | undefined {
  if (target.kind !== "execute" || (cwd !== undefined && !cwd)) return;
  return {
    scope: JSON.stringify([repository, target.spec, target.id, cwd ?? null]),
    permits(other) {
      if (otherSpec(other, repository, target.spec, cwd)) return true;
      if (other.startsWith("prepare:")) return otherPreparation(other.slice(8), repository, target);
      if (other.startsWith("edit:")) return access === "launch" ? allowsEdit(other, repository, target, cwd) : !!editDetails(other, repository);
      const row = readReservations(repository)?.find(candidate => fingerprint(candidate) === other);
      if (!row || (row.state !== "owned" && !(row.state === "outcome-unknown" && row.backgroundId))) return false;
      return independent(reservationOf(row), target, cwd);
    },
  };
}
