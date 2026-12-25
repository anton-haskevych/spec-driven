import { resolveSpec } from "../../core/spec-folders";
import type { Result } from "../../core/result";
import type { Hub } from "../../hub/open";
import { readPlansAt } from "../../plan/read-plans";
import { pickGroup, specLayout } from "../../pr/groups";
import type { CrewDeps } from "../deps";
import type { Worker } from "../rules/crews";
import { currentInstructions, instructionChanges, type Instruction, type InstructionChange, type Reader } from "../rules/instructions";
import { instructionLines } from "./briefing";
import { instructionsOf } from "./instruction-store";

// What a person told a crew, as it counts for one of its workers.

export interface ForWorker {
  // Of every instruction that counts for it, and the same as text.
  ids: string[];
  lines: string[];
  change?: InstructionChange;
  // When the newest of what changed was noted.
  changedAt: number;
}

type Plans = Pick<CrewDeps, "runner" | "now">;

export function forWorker(hub: Hub, root: string, deps: Plans, worker: Worker): Result<ForWorker> {
  const stored: Result<Instruction[]> = worker.run === undefined ? { ok: true, value: [] } : instructionsOf(hub, worker.run);
  if (!stored.ok) return stored;
  const rows = stored.value;
  // Without one nobody has to read the plan for its phases.
  if (!rows.some(({ forWorkers }) => forWorkers)) return { ok: true, value: { ids: [], lines: [], changedAt: 0 } };
  const reader = readerOf(root, deps, worker);
  if (!reader.ok) return { ok: false, reason: `nobody can tell which instructions count for it (${reader.reason})` };
  const change = instructionChanges(rows, reader.value, worker.knownInstructions), changed = [...change?.added ?? [], ...change?.ended ?? []];
  return { ok: true, value: {
    ids: currentInstructions(rows, reader.value).map(({ row }) => row.id), lines: instructionLines(rows, reader.value), ...(change && { change }),
    changedAt: Math.max(0, ...rows.filter(({ id }) => changed.includes(id)).map(({ madeAt, endedAt = 0 }) => Math.max(madeAt, endedAt))),
  } };
}

function readerOf(root: string, deps: Plans, { kind, spec, target }: Worker): Result<Reader> {
  const phases: Result<string[]> = kind === "execute" ? { ok: true, value: [target] } : phasesOfGroup(root, deps, spec, target);
  return phases.ok ? { ok: true, value: { spec, phases: phases.value } } : phases;
}

export function phasesOfGroup(root: string, deps: Plans, spec: string, name: string): Result<string[]> {
  const folder = resolveSpec(root, spec);
  if (typeof folder === "string") return { ok: false, reason: folder };
  const plans = readPlansAt(root, deps, deps.now()), state = plans.state(folder);
  const group = pickGroup(state, name, specLayout(state, plans.joined(spec)?.spec.specBranch));
  return group.ok ? { ok: true, value: group.value.phases.map(({ id }) => id) } : group;
}
