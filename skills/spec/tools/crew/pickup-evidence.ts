import { mkdirSync, realpathSync } from "node:fs";
import { changeIfUnchanged } from "../claims/atomic-file";
import { readTextIfExists } from "../core/files";
import { gitAt, gitCommonDir, stateDirIn } from "../core/git";
import { sameSession } from "../runtime/identity";
import { claudeSessionRef } from "../sessions/session-doc";
import type { CrewDeps } from "./deps";
import { readReservations } from "./machine-participants";
import { reservationOf } from "./reservations-document";
import type { WorkerReservation } from "./worker-ownership";

export function attemptFile(r: WorkerReservation) {
  const { repository, run, generation, launchKey, source, target, cwd, checkout } = r;
  const key = [repository, run, generation, launchKey, source, target, cwd, checkout?.branch, checkout?.head, checkout?.progress];
  return stateDirIn(repository, "crew", "briefs", "pickup-" + Bun.CryptoHasher.hash("sha256", JSON.stringify(key), "hex"));
}

export function requestsContinuation(r: WorkerReservation, head: string) {
  return readTextIfExists(attemptFile(r)) === "continue " + head;
}

export function requestContinuation(cwd: string, spec: string, phase: string, deps: CrewDeps) {
  const own = claudeSessionRef(deps.env);
  const git = gitAt(cwd, deps.runner);
  const common = gitCommonDir(git);
  const head = git.out(["rev-parse", "HEAD"]);
  if (!own || !common.ok || !head.ok) return false;
  const rows = readReservations(realpathSync.native(common.value));
  const worker = rows?.find(row => {
    const session = "handle" in row ? row.handle.session : row.session;
    const r = reservationOf(row);
    return session && sameSession(own, session) && r.cwd === cwd && r.target.kind === "execute"
      && r.target.spec === spec && r.target.id === phase && r.checkout;
  });
  if (!worker) return false;
  const file = attemptFile(reservationOf(worker));
  const previous = readTextIfExists(file);
  return changeIfUnchanged(file, previous, "continue " + head.value);
}

export function beforePickup(r: WorkerReservation) {
  return !!r.checkout?.bootstrap && !!r.checkout.progress && readTextIfExists(attemptFile(r)) === undefined;
}

export function refusedPickup(r: WorkerReservation) {
  return !!r.checkout?.progress && readTextIfExists(attemptFile(r)) === "refused";
}

// A concurrent refusal can create the initial fact but can never replace a possible effect.
export function recordPickup(r: WorkerReservation, state: "refused" | "entered") {
  if (!r.checkout || r.target.kind !== "execute") return;
  mkdirSync(stateDirIn(r.repository, "crew", "briefs"), { recursive: true });
  const file = attemptFile(r);
  const previous = readTextIfExists(file);
  if (previous === state || (previous !== undefined && (state === "refused" || previous.startsWith("continue ")))) return;
  if (previous !== undefined && previous !== "refused") throw Error("unknown pickup evidence");
  if (!changeIfUnchanged(file, previous, state) && readTextIfExists(file) !== "entered")
    throw Error("pickup evidence changed before dispatch");
}
