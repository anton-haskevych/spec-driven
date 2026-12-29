import { launchTitle } from "../launch/title";
import type { Worker } from "./rules/crews";
import { describeLiveness, type Liveness } from "../runtime/liveness";
import type { Pick as Work } from "./pick";

// Something that occupies a phase or PR group.
export interface Hold {
  source: "worker" | "claim";
  target: { kind: Worker["kind"]; spec: string; id: string };
  workerId?: string;
  cwd?: string;
  liveness: Liveness;
}

export function executePicks(holds: readonly Hold[]): (Work & { cwd?: string })[] {
  return holds.flatMap(({ target, cwd }) => target.kind === "execute" ? [{ spec: target.spec, phase: target.id, ...(cwd && { cwd }) }] : []);
}

// Who is in the way and whether they still run.
export function describeHolder({ target: { kind, spec, id }, liveness, workerId }: Hold): string {
  return launchTitle(spec, kind, id) + ", " + describeLiveness(liveness) + (workerId ? " (worker " + workerId + ")" : "") + ".";
}

// The same with what happens next.
export function describeHold(hold: Hold): string {
  const { liveness, source } = hold;
  const next = liveness.kind === "running" ? "Tried again when it ends. Nothing to do."
    : liveness.kind === "ended" ? "Its " + (source === "claim" ? "claim" : "place") + " was not given back yet. Next: run crew tick, which closes it out."
      : "Checked again on the next tick. Nothing to do.";
  return describeHolder(hold) + " " + next;
}
