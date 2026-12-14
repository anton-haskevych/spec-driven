import { managedTick, type ManagedTickContext, type ManagedTickPorts } from "../../crew/managed-tick";
import { startCodexWorker, type WorkerStartPorts } from "./worker-start";

export function scheduleWorkers(
  context: ManagedTickContext, ports: Pick<ManagedTickPorts, "read" | "launch" | "observers" | "decisions">, codex: WorkerStartPorts,
) {
  return managedTick(context, {
    read: ports.read, observers: ports.observers, decisions: ports.decisions,
    launch: (reservation, hold) => ports.launch(reservation, hold),
    startOwned: { codex: (ctx, reservation, hold) => startCodexWorker(ctx, reservation, hold, codex) },
  });
}
