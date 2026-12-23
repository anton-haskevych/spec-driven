import { realpathSync } from "node:fs";
import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { normalizePhaseHint, parseContextRequest } from "../context/request";
import { gitAt, gitCommonDir } from "../core/git";
import { callerContext } from "../runtime/caller-context";
import { sameSession, sameSource } from "../runtime/identity";
import { claudeSessionRef } from "../sessions/session-doc";
import { livenessOf } from "../runtime/liveness";
import { runIdentity } from "./background-admission";
import { currentReadings } from "./held-work";
import { runFileName, runFileStore, type CrewDeps } from "./deps";
import { readReservations } from "./machine-participants";
import { pickupScope } from "./pickup-scope";
import { workerTitle, reservationOf, type ReservedWorker } from "./reservations-document";
import type { WorkerHandle } from "./worker-ownership";

function request(args: readonly string[]) {
  const [cmd, action, spec, phase] = args;
  if (cmd === "context") {
    const { mode, name, hint } = parseContextRequest(args.slice(1), () => true);
    if (mode === "execute" && name && hint) return { spec: name, phase: normalizePhaseHint(hint) };
  }
  if (args.length === 2 && cmd === "join" && action) return { spec: action };
  if (args.length === 4 && ((cmd === "trees" && action === "place") || (cmd === "claim" && action === "take")))
    return { spec, phase };
}

function currentJob(row: ReservedWorker, deps: CrewDeps, id: string) {
  if (callerContext() || row.state !== "outcome-unknown" || !row.backgroundId || !id.startsWith(row.backgroundId + "-")) return false;
  const { sessionId, cwd, title, facts } = currentReadings(deps, row.reservation.repository).claude.of(row.backgroundId);
  return sessionId === id && livenessOf(facts).kind !== "ended" && cwd === row.reservation.cwd && title === workerTitle(row.reservation.target);
}

export function pickupFor(cwd: string, args: readonly string[], deps: CrewDeps, native?: WorkerHandle) {
  const command = request(args);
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
