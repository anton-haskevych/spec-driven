import { runAction, type RowStore } from "../../core/run-action";
import { LEAVE_NOW } from "../message-text";
import type { Leaving } from "../rules/cloud-run";
import type { Worker } from "../rules/crews";
import { tell, type MessagePorts } from "./message";

// A person stops a cloud worker or wants its phase back. That is saved first, so it ends whether it hears of it or not.

const LAST_PUSH_MS = 5 * 60_000;

// What it was told before doesn't matter any more. Said again, it keeps its five minutes.
export function leaving({ message: _, ...worker }: Worker, wish: Omit<Leaving, "by">, by: number): Worker {
  const cloud = worker.cloud!;
  return { ...worker, cloud: { ...cloud, leaves: { by: Math.min(cloud.leaves?.by ?? by, by), ...wish } } };
}

// `confirmed`: the newest message it confirmed. `atOnce`: its crew has no overseer, so nobody can tell it anything or look again
// in five minutes. Answers with why its wish was not saved.
export async function askToLeave(ports: MessagePorts, row: RowStore<Worker>, wish: Omit<Leaving, "by">, { confirmed, boundary, atOnce }: { confirmed?: number; boundary?: string; atOnce: boolean }): Promise<string | undefined> {
  const worker = row.read();
  if (!worker?.cloud) return "it is gone";
  const isAskedAlready = worker.cloud.leaves !== undefined;
  const refused = row.save(worker, leaving(worker, wish, ports.now() + (atOnce ? 0 : LAST_PUSH_MS)));
  if (refused !== undefined || isAskedAlready || atOnce || worker.state !== "started") return refused;
  // Nobody can make sure that it hears this, and it ends all the same.
  await runAction(row, tell(ports, { text: LEAVE_NOW, resume: false }, { confirmed, boundary }));
  return undefined;
}
