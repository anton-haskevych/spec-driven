import type { SessionRef } from "../runtime/sessions";
import { crewHost } from "../runtime/crew-host";
import type { CrewDeps } from "./deps";
import { machineIndex, unavailable, type MachineIndex } from "./machine-index";
import { participants } from "./machine-participants";
import { reserveOnMachine } from "./managed-run-capacity";
import { ordinaryCapacity } from "./ordinary-capacity";
import type { ReservationContext, ReservationRequest } from "./reservations";
import type { Caps } from "./run-state";
import type { WorkerHandle } from "./worker-ownership";

export async function nativeStops(deps: CrewDeps, records: ReturnType<typeof participants>) {
  const inspect = crewHost()?.stopped ?? deps.machine?.stopped;
  if (!records || !inspect) return [];
  const handles = [...records.workers.values()].flat().flatMap(row =>
    row.state === "owned" && row.handle.reservation.checkout && row.handle.reservation.target.kind === "execute"
      && row.handle.session.source.runtime === "codex" ? [row.handle] : []);
  return handles.length ? inspect(handles) : [];
}

export async function reserveOrdinary(index: MachineIndex, ctx: ReservationContext, request: ReservationRequest,
  deps: CrewDeps, caps: Caps, self?: SessionRef) {
  const attempt = (stopped: WorkerHandle[]) => reserveOnMachine(index.directory, {
    ...ctx,
    async refresh(verify) {
      const live = machineIndex(index.directory);
      if (!live || live.epoch !== index.epoch || !verify().ok || (ctx.controlCurrent && !ctx.controlCurrent())) return unavailable;
      return ordinaryCapacity(live, ctx, deps, caps, request.target, self, stopped);
    },
  }, request);
  const first = await attempt([]);
  if (first.ok || request.target.kind !== "execute"
    || (first.reason !== "machine capacity reached" && first.reason !== "crew capacity reached")) return first;
  try {
    const stopped = await nativeStops(deps, participants(index, "ordinary"));
    return stopped.length ? attempt(stopped) : first;
  } catch { return unavailable; }
}
