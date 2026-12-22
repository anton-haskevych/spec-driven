import { crewFull, machineFull } from "./slot-admission";
import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { sectionLines } from "../core/markdown-sections";
import { CHANGED, transaction } from "./reservation-transaction";
import { runFileStore, type CrewDeps } from "./deps";
import type { SessionRef } from "../runtime/sessions";
import { machineIndex, unavailable, type MachineIndex } from "./machine-index";
import { participants } from "./machine-participants";
import { reserveOnMachine } from "./managed-run-capacity";
import { capacityFrom } from "./ordinary-capacity";
import { readCodex, readWorkers } from "./gather-liveness";
import { livenessOf } from "../runtime/liveness";
import { parseRunFile } from "./run-state";
import { launchRowOf } from "./holds";
import { workerTitle } from "./reservations-document";
import { reservationFacts, type CodexReading } from "./worker-facts";
import type { ReservationContext, ReservationRequest } from "./reservations";
import type { Caps } from "./run-state";
import type { StartingWorker } from "./worker-ownership";

export async function reserveOrdinary(index: MachineIndex, ctx: ReservationContext, request: ReservationRequest,
  deps: CrewDeps, caps: Caps, self?: SessionRef) {
  let sources: string[] = [];
  let terminal: StartingWorker[] = [];
  let heldByRow = false;
  const attempt = (codex: readonly CodexReading[]) => reserveOnMachine(index.directory, {
    ...ctx,
    async refresh(verify, _, records) {
      const live = machineIndex(index.directory);
      if (!live || live.epoch !== index.epoch || !verify().ok || (ctx.controlCurrent && !ctx.controlCurrent())) return unavailable;
      const result = capacityFrom(live, ctx, deps, caps, records ?? participants(live, "ordinary"), request.target, self, codex);
      heldByRow = !!result.heldByRow;
      if (result.ok) {
        sources = result.value.sources ?? [];
        terminal = result.value.terminal ?? [];
      }
      return result;
    },
  }, request);
  // Asking Codex is slow, so it happens only when the answer can change a refusal, and never under the lock.
  const first = await attempt([]);
  const full = first === machineFull || first === crewFull;
  if (first.ok || (!full && !heldByRow)) return first;
  try {
    const local = first !== machineFull;
    const relevant = (r: { repository: string }) => !local || r.repository === ctx.repository;
    const receipts = full ? terminal.filter(row => first === machineFull || row.reservation.run === ctx.run) : [];
    const unmarked: string[] = [];
    for (const row of receipts) if (!await endReceipt(index, deps, row)) unmarked.push(workerTitle(row.reservation.target));
    const codex = await readCodex(deps, participants(index, "ordinary"), relevant);
    const result = receipts.length || codex.length ? await attempt(codex) : first;
    if (result.ok) return result;
    const held = [...(result.reason === machineFull.reason ? sources : []),
      ...unmarked.map(title => title + " ended, but its launch could not be marked. Tried again on the next launch")];
    return held.length && (result === machineFull || result === crewFull)
      ? { ok: false, reason: result.reason + " · " + held.join(" · ") } as const : result;
  } catch { return unavailable; }
}

async function endReceipt(index: MachineIndex, deps: CrewDeps, expected: StartingWorker): Promise<boolean> {
  const { repository, run, generation, target } = expected.reservation;
  const projectDir = dirname(repository);
  const store = runFileStore(projectDir, deps.runner, run === "run.md" ? undefined : target.spec);
  const text = store.ok && store.value.read();
  if (!store.ok || !text || sectionLines(text, "Closing worker").length) return false;
  const row = launchRowOf(expected, parseRunFile(text).launched.map(entry => ({ ...entry, repository, run })));
  const marked = await transaction({
    repository, run, generation, projectDir, runner: deps.runner, background: true, ordinary: true,
    controlCurrent: () => store.value.read() === text,
    machineCurrent: () => machineIndex(index.directory)?.revision === index.revision,
    refresh: async () => ({ ok: true, value: { repository, run, generation, otherMachineWorkers: 0,
      capsAfterUnreservedWork: { workers: 0, babysitters: 0 } } }),
  }, ({ workers }) => {
    const current = workers.find(saved => isDeepStrictEqual(saved, expected));
    // Read again here: the worker may have resumed since capacity was counted.
    const liveness = livenessOf(reservationFacts(readWorkers(deps, repository, index.claudeHome), expected, row?.at));
    if (!current || !("reservation" in current) || liveness.kind !== "ended") return CHANGED;
    current.reservation.endedLaunchKey = current.reservation.launchKey;
    return { ok: true, value: true };
  }, undefined, expected.reservation);
  return marked.ok;
}
