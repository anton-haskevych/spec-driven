import { realpathSync } from "node:fs";
import { gitAt, gitCommonDir, runnerName } from "../core/git";
import type { Result } from "../core/result";
import { crewHost, sessionHost } from "../runtime/crew-host";
import { sameSession } from "../runtime/identity";
import type { SessionRef } from "../runtime/sessions";
import { claudeSessionRef } from "../sessions/session-doc";
import { localEnrollment } from "./background-enrollment";
import type { CrewDeps } from "./deps";
import { machineIndex, prepareMachine, unavailable } from "./machine-index";
import { readReservations } from "./machine-participants";
import { reserveOnMachine } from "./managed-run-capacity";
import { MACHINE_WORKERS } from "./machine";
import { canDispatch, ordinaryCapacity, workerTitle } from "./ordinary-capacity";
import { updateBackground, type ReservationContext, type ReservationRequest } from "./reservations";
import { reservationOf, targetKey, type ReservedWorker } from "./reservations-document";
import type { StartingWorker } from "./worker-ownership";

export function independent(row: ReservedWorker): row is StartingWorker {
  return "reservation" in row && row.reservation.run.startsWith("independent/");
}

const caps = { workers: MACHINE_WORKERS, babysitters: 0 };
const held = { ok: false, reason: "Assignment held by another session or checkout." } as const;

function context(projectDir: string, deps: CrewDeps, identity: Pick<ReservationContext, "repository" | "run" | "generation">,
  target: ReservationRequest["target"], self?: SessionRef): ReservationContext {
  const { repository, run, generation } = identity;
  const directory = deps.machine!.directory(repository);
  const index = machineIndex(directory);
  const live = () => index && machineIndex(directory)?.revision === index.revision;
  return { projectDir, runner: deps.runner, background: true, ordinary: true, repository, run, generation,
    machineCurrent: () => !!live(),
    async refresh(verify, request) {
      if (!index || !index.repositories.includes(repository) || !live() || !verify().ok) return unavailable;
      if (request) return ordinaryCapacity(index, identity, deps, caps, target, self);
      return { ok: true, value: { repository, run, generation, capsAfterUnreservedWork: caps, otherMachineWorkers: 0 } };
    } };
}

function attempt(ctx: ReservationContext, row: StartingWorker) {
  let current = row;
  return {
    cancel: async () => (await updateBackground(ctx, current, undefined)).ok,
    async bind(cwd: string, session?: SessionRef, backgroundId?: string) {
      if (current.state === "starting" && current.reservation.cwd === ctx.repository
        && !canDispatch(ctx.repository, current.reservation.target, cwd)) return false;
      const next: StartingWorker = { state: "outcome-unknown", reservation: { ...current.reservation, cwd }, ...(session && { session }), ...(backgroundId && { backgroundId }) };
      if (!(await updateBackground(ctx, current, next)).ok) return false;
      current = next;
      return true;
    },
  };
}

type Attempt = ReturnType<typeof attempt>;

export async function startIndependent(projectDir: string, deps: CrewDeps, spec: string, id: string,
  taking: boolean): Promise<Result<Attempt | undefined>> {
  const own = claudeSessionRef(deps.env);
  const git = gitAt(projectDir, deps.runner);
  const common = gitCommonDir(git);
  if (!common.ok || !own || !deps.machine) return unavailable;
  const repository = realpathSync.native(common.value);
  const rows = readReservations(repository);
  if (!rows) return unavailable;
  const target = { kind: "execute", spec, id } as const;
  const match = rows.find(row => targetKey(reservationOf(row).target) === targetKey(target));
  if (match) {
    if (!taking || reservationOf(match).cwd !== projectDir) return held;
    if ("handle" in match) return crewHost() && sameSession(match.handle.session, own) ? { ok: true, value: undefined } : held;
    if (match.session) return sameSession(match.session, own) ? { ok: true, value: undefined } : held;
    if (!match.backgroundId || own.source.runtime !== "claude" || !own.id.startsWith(match.backgroundId)) return held;
    const roster = deps.agents();
    if (!roster.ok || !roster.value.some(a => a.sessionId === own.id && a.cwd === projectDir
      && a.id === match.backgroundId && a.name === workerTitle(target))) return held;
    const ctx = context(projectDir, deps, match.reservation, target);
    return await attempt(ctx, match).bind(projectDir, own, match.backgroundId) ? { ok: true, value: undefined } : held;
  }
  if (crewHost() || (taking && rows.some(row => reservationOf(row).cwd === projectDir))) return held;
  return reserveIndependent(projectDir, repository, deps, own, target, taking);
}

async function reserveIndependent(projectDir: string, repository: string, deps: CrewDeps, session: SessionRef,
  target: ReservationRequest["target"], taking: boolean): Promise<Result<Attempt>> {
  const { host: machine, directory } = deps.machine!;
  const root = directory(repository);
  const runner = runnerName(gitAt(projectDir, deps.runner));
  if (!runner.ok) return runner;
  const generation = crypto.randomUUID();
  const identity = { repository, run: "independent/" + generation, generation, owner: { session, machine } };
  const enrollment = localEnrollment(root, identity, deps);
  if (!prepareMachine(root, repository, deps.runner, enrollment))
    return { ok: false, reason: enrollment.problem ?? unavailable.reason };
  const ctx = context(projectDir, deps, identity, target, taking ? session : undefined);
  const revision = sessionHost()?.revision ?? "sha256:" + Bun.CryptoHasher.hash("sha256", generation, "hex");
  const row = await reserveOnMachine(root, ctx, { target, machine, user: runner.value, source: session.source,
    revision, cwd: taking ? projectDir : repository });
  if (!row.ok) return row;
  const value = attempt(ctx, row.value);
  if (taking && !await value.bind(projectDir, session)) {
    await value.cancel();
    return held;
  }
  return { ok: true, value };
}

export async function releaseIndependent(projectDir: string, deps: CrewDeps, spec: string, phases: string[]) {
  const own = claudeSessionRef(deps.env);
  const common = gitCommonDir(gitAt(projectDir, deps.runner));
  if (!common.ok || !own) return false;
  const rows = readReservations(realpathSync.native(common.value));
  if (!rows) return false;
  for (const row of rows.filter(independent)) {
    const r = row.reservation;
    if (r.target.spec !== spec || !phases.includes(r.target.id) || !row.session || !sameSession(row.session, own)) continue;
    const ctx = context(projectDir, deps, r, r.target);
    ctx.controlCurrent = () => canDispatch(r.repository, r.target, projectDir);
    if (r.cwd !== projectDir || !await attempt(ctx, row).cancel()) return false;
  }
  return true;
}
