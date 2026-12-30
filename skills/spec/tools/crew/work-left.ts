import type { SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import { readySet } from "../ready/ready-set";
import { whyNoWorker } from "../ready/who-runs";
import type { ClosedWork } from "./closed-work";
import type { Pick as Work } from "./pick";

// Open setup and checks are no obligation of the crew's. But whatever a worker could do now, also when it has to be named, would
// find no crew any more. What was tried in vain or stopped by a person doesn't count. But the end of the crew is the last time
// that anybody hears of what was tried in vain, and nobody reads what a background tick says.
export function hasWorkForCrew(spec: string, world: ReadyWorld, closed: Pick<ClosedWork, "stopped" | "stoodDown">, background: boolean): boolean {
  return workersCouldDo(spec, world).some((work) => (background || !closed.stopped(work)) && !closed.stoodDown(work));
}

// Tried in vain.
export function stoppedWork(spec: string, world: ReadyWorld, closed: Pick<ClosedWork, "stopped" | "stoodDown">): Work[] {
  return workersCouldDo(spec, world).filter((work) => closed.stopped(work) && !closed.stoodDown(work));
}

interface ReadyWorld { states: ReadonlyMap<string, SpecState>; nodes?: ReadonlyMap<string, SpecNode> }

function workersCouldDo(spec: string, { states, nodes }: ReadyWorld): Work[] {
  const state = states.get(spec);
  if (!state || !nodes) return [];
  return readySet(state, nodes).ready.filter((phase) => !whyNoWorker(spec, phase, { place: "here", by: "named" })).map(({ id }) => ({ spec, phase: id }));
}
