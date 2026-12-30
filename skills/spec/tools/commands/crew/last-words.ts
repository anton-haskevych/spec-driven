import { rowKey } from "../../core/row-key";
import type { ClosedWork } from "../../crew/closed-work";
import type { Worker } from "../../crew/rules/crews";
import type { TickWorld } from "./tick-world";

// What the last worker of each phase that is not started again said.
export async function wordsOfStopped({ ready }: TickWorld, closed: ClosedWork, wordsOf: (worker: Worker) => Promise<string | undefined>): Promise<Map<Worker, string>> {
  const words = new Map<Worker, string>();
  for (const { spec, phase } of ready) {
    const last = phase !== undefined && closed.stopped({ spec, phase }) ? closed.last({ spec, phase }) : undefined;
    const said = last && await wordsOf(last);
    if (last && said) words.set(last, said);
  }
  return words;
}
