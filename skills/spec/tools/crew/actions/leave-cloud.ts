import { runAction, type RowStore } from "../../core/run-action";
import { LEAVE_NOW } from "../message-text";
import type { Leaving } from "../rules/cloud-run";
import type { Worker } from "../rules/crews";
import { tell, type MessagePorts } from "./message";

// A person stops a cloud worker or wants its phase back. That is saved first, so it ends whether it hears of it or not.

const LAST_PUSH_MS = 5 * 60_000;

// What it was told before doesn't matter any more. Said again, it keeps its five minutes.
export function leaving({ message: _, ...worker }: Worker, wish: Pick<Leaving, "why" | "notes">, by: number): Worker {
  const cloud = worker.cloud!;
  return { ...worker, cloud: { ...cloud, leaves: { ...cloud.leaves, by: Math.min(cloud.leaves?.by ?? by, by), ...wish } } };
}

export function requestStop(ports: MessagePorts, confirmed: number, boundary: string, number?: number) {
  function update(row: Worker, retry?: number): Worker {
    const cloud = row.cloud!, { retry: _, ...leaves } = cloud.leaves!;
    return { ...row, cloud: { ...cloud, leaves: { ...leaves, ...(retry && { retry }) } } };
  }
  return tell(ports, { text: LEAVE_NOW, resume: false, stop: true }, {
    confirmed, boundary, number, also: row => update(row),
    tried: (row, n, busy) => update(row, busy ? n : undefined),
  });
}

export async function askToLeave(ports: MessagePorts, row: RowStore<Worker>, wish: Pick<Leaving, "why" | "notes">,
  { confirmed = 0, boundary, atOnce, idle }: { confirmed?: number; boundary?: string; atOnce: boolean; idle?: boolean }): Promise<string | undefined> {
  const worker = row.read();
  if (!worker?.cloud || worker.state !== "started" && worker.state !== "uncertain") return "it is gone";
  const previous = worker.cloud.leaves;
  const saved = leaving(worker, wish, ports.now() + (atOnce ? 0 : LAST_PUSH_MS));
  const refused = row.save(worker, previous ? { ...worker, cloud: saved.cloud } : saved);
  if (refused !== undefined || atOnce || worker.state !== "started" || (idle && !worker.cloud.turn) || (previous && !previous.retry)) return refused;
  const stop = requestStop(ports, confirmed, boundary ?? "", previous?.retry);
  await runAction(row, current => current.cloud?.leaves?.retry === previous?.retry && !current.message ? stop(current) : undefined);
  return undefined;
}
