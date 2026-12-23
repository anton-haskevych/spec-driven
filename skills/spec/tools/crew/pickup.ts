import { realpathSync } from "node:fs";
import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gitAt, gitCommonDir } from "../core/git";
import { callerContext } from "../runtime/caller-context";
import { sameSession, sameSource } from "../runtime/identity";
import { claudeSessionRef } from "../sessions/session-doc";
import { livenessOf } from "../runtime/liveness";
import { startsOn, type Assignment } from "./assignment";
import { tookClaim } from "./claim-state";
import { endedWorkers } from "./closed-work";
import { workersOf } from "./read-workers";
import { runIdentity } from "./background-admission";
import { currentReadings } from "./held-work";
import { runFileName, runFileStore, type CrewDeps } from "./deps";
import { readReservations } from "./machine-participants";
import { pickupScope } from "./pickup-scope";
import { workerTitle, reservationOf, type ReservedWorker } from "./reservations-document";
import type { WorkerHandle, WorkerReservation } from "./worker-ownership";

// The same from a reservation, until the crews are rows.
export function assignmentIn(r: WorkerReservation): Assignment {
  const { target, cwd, user, run, repository, checkout } = r;
  const { branch, head, progress } = checkout ?? {};
  return { spec: target.spec, phase: target.id, cwd, person: user, ofSpecCrew: run === runFileName(target.spec), hasClaimed: tookClaim(r),
    ...(branch && { branch }), ...(head && { head }), ...(progress && { progress }),
    ended: endedWorkers(workersOf(repository), { spec: target.spec, phase: target.id }, cwd) };
}

function currentJob(row: ReservedWorker, deps: CrewDeps, id: string) {
  if (callerContext() || row.state !== "outcome-unknown" || !row.backgroundId || !id.startsWith(row.backgroundId + "-")) return false;
  const { sessionId, cwd, title, facts } = currentReadings(deps, row.reservation.repository).claude.of(row.backgroundId);
  return sessionId === id && livenessOf(facts).kind !== "ended" && cwd === row.reservation.cwd && title === workerTitle(row.reservation.target);
}

export function pickupFor(cwd: string, args: readonly string[], deps: CrewDeps, native?: WorkerHandle) {
  const command = startsOn(args);
  if (!command) return native?.reservation.target.kind === "execute" ? { effect: native.reservation } : undefined;
  if (callerContext() && !native) return;
  const own = claudeSessionRef(deps.env);
  if (!own) return;
  const common = gitCommonDir(gitAt(cwd, deps.runner));
  if (!common.ok) return;
  const repository = realpathSync.native(common.value);
  const read = () => readReservations(repository)?.filter(row => reservationOf(row).cwd === cwd);
  const rows = read();
  const row = rows?.[0];
  if (!row || rows?.length !== 1) return;
  const r = reservationOf(row);
  if (r.target.kind !== "execute" || r.target.spec !== command.spec || (command.phase && r.target.id !== command.phase)
    || (r.run !== runFileName(undefined) && r.run !== runFileName(command.spec))) return;
  const store = runFileStore(cwd, deps.runner, r.run === "run.md" ? undefined : command.spec);
  const valid = () => {
    const text = store.ok && store.value.read();
    const run = store.ok && text && runIdentity(store.value, text, r.machine);
    if (!run || r.user !== run.runner || r.machine !== deps.machine?.host || !sameSource(r.source, own.source)
      || run.repository !== r.repository || run.run !== r.run || run.generation !== r.generation
      || runFileName(run.spec ?? undefined) !== r.run || realpathSync.native(cwd) !== cwd) return false;
    if (native) return row.state === "owned" && sameSession(own, native.session) && callerContext()?.revision === r.revision
      && isDeepStrictEqual(row.handle, native);
    return !r.endedLaunchKey && r.source.runtime === "claude" && "reservation" in row && (!row.session || sameSession(own, row.session))
      && currentJob(row, deps, own.id);
  };
  if (!valid()) {
    if (native || ("reservation" in row && (row.session ? sameSession(row.session, own)
      : row.backgroundId && own.id.startsWith(row.backgroundId + "-"))))
      throw Error("worker pickup refused before dispatch: assignment or job changed");
    return;
  }
  return {
    reservation: r,
    overlap: pickupScope(row),
    current: (dir: string) => dirname(dir) === repository && valid() && isDeepStrictEqual(read(), [row]),
  };
}
