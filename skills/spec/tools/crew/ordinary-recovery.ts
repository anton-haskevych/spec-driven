import { observedMessage, type StoppedWorker } from "./worker-followup";
import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { sectionLines } from "../core/markdown-sections";
import { CHANGED, transaction } from "./reservation-transaction";
import { runFileStore, type CrewDeps } from "./deps";
import type { SessionRef } from "../runtime/sessions";
import { crewHost } from "../runtime/crew-host";
import { machineIndex, unavailable, type MachineIndex } from "./machine-index";
import { participants } from "./machine-participants";
import { reserveOnMachine } from "./managed-run-capacity";
import { capacityFrom, terminalReceipt } from "./ordinary-capacity";
import type { ReservationContext, ReservationRequest } from "./reservations";
import type { Caps } from "./run-state";
import type { StartingWorker } from "./worker-ownership";

export async function nativeStops(deps: CrewDeps, records: ReturnType<typeof participants>,
  relevant: (r: StartingWorker["reservation"]) => boolean = () => true) {
  const inspect = crewHost()?.stopped ?? deps.machine?.stopped;
  if (!records || !inspect) return [];
  const handles = [...records.workers.values()].flat().flatMap(row =>
    row.state === "owned" && row.handle.reservation.checkout && row.handle.reservation.target.kind === "execute"
      && row.handle.session.source.runtime === "codex" && relevant(row.handle.reservation) ? [row.handle] : []);
  const versions = new Map(handles.map(handle => [handle.reservation.launchKey, observedMessage(handle)]));
  const stopped = handles.length ? await inspect(handles) : [];
  return stopped.flatMap(handle => {
    const key = handle.reservation.launchKey;
    const version = versions.get(key);
    return !versions.has(key) || version === null ? [] : [{ ...handle, observedMessage: version }];
  });
}

export async function reserveOrdinary(index: MachineIndex, ctx: ReservationContext, request: ReservationRequest,
  deps: CrewDeps, caps: Caps, self?: SessionRef) {
  let sources: string[] = [];
  let terminal: StartingWorker[] = [];
  const attempt = (stopped: StoppedWorker[]) => reserveOnMachine(index.directory, {
    ...ctx,
    async refresh(verify, _, records) {
      const live = machineIndex(index.directory);
      if (!live || live.epoch !== index.epoch || !verify().ok || (ctx.controlCurrent && !ctx.controlCurrent())) return unavailable;
      const result = capacityFrom(live, ctx, deps, caps, records ?? participants(live, "ordinary"), request.target, self, stopped);
      if (result.ok) {
        sources = result.value.sources ?? [];
        terminal = result.value.terminal ?? [];
      }
      return result;
    },
  }, request);
  const first = await attempt([]);
  if (first.ok || request.target.kind !== "execute"
    || (first.reason !== "machine capacity reached" && first.reason !== "crew capacity reached")) return first;
  try {
    const local = first.reason === "crew capacity reached";
    const relevant = (r: StartingWorker["reservation"]) => !local || (r.repository === ctx.repository && r.run === ctx.run);
    const receipts = terminal.filter(row => relevant(row.reservation));
    for (const row of receipts) await endReceipt(index, deps, row);
    const stopped = await nativeStops(deps, participants(index, "ordinary"), relevant);
    const result = receipts.length || stopped.length ? await attempt(stopped) : first;
    if (!result.ok && result.reason === "machine capacity reached" && sources.length)
      return { ok: false, reason: result.reason + " · " + sources.join(" · ") } as const;
    return result;
  } catch { return unavailable; }
}

async function endReceipt(index: MachineIndex, deps: CrewDeps, expected: StartingWorker) {
  const { repository, run, generation, target } = expected.reservation;
  const projectDir = dirname(repository);
  const store = runFileStore(projectDir, deps.runner, run === "run.md" ? undefined : target.spec);
  const text = store.ok && store.value.read();
  if (!store.ok || !text || sectionLines(text, "Closing worker").length) return;
  await transaction({
    repository, run, generation, projectDir, runner: deps.runner, background: true, ordinary: true,
    controlCurrent: () => store.value.read() === text,
    machineCurrent: () => machineIndex(index.directory)?.revision === index.revision,
    refresh: async () => ({ ok: true, value: { repository, run, generation, otherMachineWorkers: 0,
      capsAfterUnreservedWork: { workers: 0, babysitters: 0 } } }),
  }, ({ workers }) => {
    const current = workers.find(row => isDeepStrictEqual(row, expected));
    const jobs = deps.machine?.inventory?.(index.claudeHome) ?? deps.agents();
    if (!current || !("reservation" in current) || !jobs.ok || !jobs.value.some(job => terminalReceipt(expected, job))) return CHANGED;
    current.reservation.endedLaunchKey = current.reservation.launchKey;
    return { ok: true, value: true };
  }, undefined, expected.reservation);
}
