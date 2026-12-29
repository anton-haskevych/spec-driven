import { codexThread } from "../runtime/identity";
import type { Worker } from "./rules/crews";
import { giveUpStep } from "./rules/worker-life";
import type { Need } from "./rules/worker-need";

export interface Named { id: string; title: string }

export function waitingLine({ title }: Pick<Named, "title">, reason: string, then = "Nothing to do"): string {
  return "Waiting: " + title + " · " + reason + ". Only this work waits. Checked again on the next tick. " + then + ".";
}

// What the overseer does about a worker that has not ended. A babysitter that ended its turn waits for CI.
export function needLines(entry: Named, work: Pick<Worker, "kind" | "spec" | "target" | "cloud">, need: Need): string[] {
  if (need.kind === "unknown" && work.cloud) return [waitingLine(entry, need.text, "The ticks settle it")];
  if (need.kind === "unknown") return [waitingLine(entry, need.text, `The same after several ticks: ${giveUpStep(work)}`)];
  if (need.kind === "person" && work.cloud) return [`Needs you: ${entry.title} · waits for ${need.waitingFor}`];
  if (need.kind === "person") return [codexThread(entry.id) !== undefined ? entry.title + " held · " + need.waitingFor
    : `Needs you: ${entry.title} · ${entry.id} waits on ${need.waitingFor} → claude attach ${entry.id}`];
  if (need.kind === "turn-ended" && work.kind !== "babysit") return [`Hand off now → SendMessage "${entry.title}" (${entry.id} ended its turn on text)`];
  return [];
}
