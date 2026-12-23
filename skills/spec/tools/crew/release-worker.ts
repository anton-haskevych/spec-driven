import { hostname } from "node:os";
import { isDeepStrictEqual } from "node:util";
import type { Result } from "../core/result";
import { gitAt } from "../core/git";
import { livenessOf, describeLiveness, type Liveness } from "../runtime/liveness";
import { legacyClaudeRef } from "../sessions/own";
import { betweenWrites } from "../workspaces/admission";
import { EditInProgress } from "../workspaces/edit-marker";
import { reservationContext, runIdentity } from "./background-admission";
import { buildLaunchReleased } from "./build-launch-released";
import { releaseEndedClaim, type ClaimRelease } from "./claim-recovery";
import type { CrewDeps, RunFileStore } from "./deps";
import { currentReadings } from "./held-work";
import { knownWorker } from "./known-worker";
import { machineDirectory, machineIndex } from "./machine-index";
import { readReservations } from "./machine-participants";
import { reservationOf, workerTitle, type ReservedWorker } from "./reservations-document";
import { removeWorker } from "./reservations";
import { reservationFacts, type CodexReading } from "./worker-facts";
import { observedMessage } from "./worker-followup";

export interface EndedWorker {
  worker: ReservedWorker;
  // When its launch row was written.
  at?: string;
  codex: readonly CodexReading[];
  // Where its work ended. Read before, so a folder that is gone still has an answer.
  endHead?: string;
  doneTasks?: string[];
  // Whether this session may still write that run.
  control(text: string): boolean;
}

export type Released = Result<{ claim: "released" | "none" }> | EditInProgress;
const refuse = (reason: string) => ({ ok: false, reason } as const);

export function workerLiveness(deps: CrewDeps, { worker, at, codex }: Pick<EndedWorker, "worker" | "at" | "codex">): Liveness {
  return livenessOf(reservationFacts(currentReadings(deps, reservationOf(worker).repository, codex), worker, at));
}

// The one way an ended worker loses its claim and its reservation. Everything that could have changed since the
// decision is read again under the lease: control of the run, the exact reservation, and whether the worker woke up.
export async function releaseWorker(store: RunFileStore, deps: CrewDeps, text: string, ended: EndedWorker): Promise<Released> {
  const { worker, endHead, doneTasks, control } = ended;
  const r = reservationOf(worker);
  try {
    const machine = deps.machine?.host ?? hostname();
    const current = runIdentity(store, text, machine);
    if (!current || !control(text)) return refuse("this session no longer controls the run");
    if (r.repository !== current.repository || r.run !== current.run || r.generation !== current.generation
      || r.machine !== current.owner.machine || r.user !== current.runner) return refuse("its reservation belongs to another run, computer or user");
    const directory = deps.machine?.directory(r.repository) ?? machineDirectory();
    const index = machineIndex(directory);
    if (!index || index.machine !== machine || !index.repositories.includes(r.repository)) return refuse("this computer or project is not enrolled");
    if (!readReservations(r.repository)?.some(row => isDeepStrictEqual(row, worker))) return refuse("its reservation changed");
    const handle = "handle" in worker ? worker.handle : undefined;
    const version = observedMessage(r);
    if (version === null) return refuse("a message to it is still unconfirmed");
    if (handle) {
      // Only the same turn that was judged may be closed. A resumed worker is somebody's work again.
      const seen = ended.codex.find(entry => isDeepStrictEqual(entry.handle, handle))?.reading.lastTurn;
      const [reading] = await betweenWrites(() => deps.hosts[handle.session.source.runtime].list([knownWorker(handle)]));
      if (!reading) return refuse("its host gave no answer");
      const now = livenessOf(reading.facts);
      if (now.kind !== "ended") return refuse("its worker is " + describeLiveness(now));
      if (reading.lastTurn !== seen) return refuse("its worker went on after it was judged");
      ended = { ...ended, codex: [{ known: { id: reading.id, title: workerTitle(r.target) }, handle, reading, observedMessage: version }] };
    }

    const ctx = reservationContext(store, deps, current, text);
    ctx.machineCurrent = () => machineIndex(directory)?.revision === index.revision && observedMessage(r) === version;
    let refused: string | undefined;
    let claim: ClaimRelease | undefined;
    ctx.retireClaim = unchanged => {
      const stopped = () => {
        const liveness = workerLiveness(deps, ended);
        refused = liveness.kind === "ended" ? undefined : "its worker is " + describeLiveness(liveness);
        return !refused && unchanged();
      };
      if (!stopped()) return false;
      claim = releaseEndedClaim(gitAt(ctx.projectDir, deps.runner), worker, stopped);
      if (claim.kind === "refused") refused ??= claim.reason;
      return claim.kind !== "refused";
    };
    const session = handle?.session ?? ("session" in worker ? worker.session : undefined)
      ?? ("backgroundId" in worker && worker.backgroundId ? legacyClaudeRef(worker.backgroundId) : undefined);
    if (!session) return refuse("no worker was ever recorded for it");
    const removed = await removeWorker(ctx, worker, { kind: "released", fact: () => buildLaunchReleased({
      worker, session, projectDir: ctx.projectDir, runner: deps.runner, endHead, doneTasks, now: deps.now() }) });
    if (removed instanceof EditInProgress) return removed;
    if (!removed.ok) return refused ? refuse(refused) : removed;
    return { ok: true, value: { claim: claim?.kind === "released" ? "released" : "none" } };
  } catch (error) { return refuse("it could not be checked: " + String(error)); }
}
