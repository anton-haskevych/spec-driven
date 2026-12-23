import type { PhaseState } from "../../core/spec-state";
import type { PrGroup } from "../groups";

export function prTitle(spec: string, group: PrGroup): string {
  const [first, ...rest] = group.phases;
  const name = first?.name ?? group.name ?? spec;
  return `${spec}: ${name}${rest.length > 0 ? ` (+${rest.length} more)` : ""}`;
}

// `newTasks`: for a phase an earlier PR carried, what is new in it.
export function prBody(specPath: string, group: PrGroup, newTasks: ReadonlyMap<string, readonly string[]> = new Map()): string {
  const bullets = group.phases.map((phase) => `- ${newTasks.has(phase.id) ? `${phase.name}: ${newTasks.get(phase.id)?.join("; ")}` : plainWords(phase)}`);
  return [...(bullets.length > 0 ? [bullets.join("\n"), ""] : []), `Spec: ${specPath}/`].join("\n");
}

function plainWords(phase: PhaseState): string {
  return phase.summary?.outcome ?? phase.summary?.goal ?? phase.name;
}
