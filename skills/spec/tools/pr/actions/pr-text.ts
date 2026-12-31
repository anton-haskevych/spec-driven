import type { PhaseState } from "../../core/spec-state";
import type { PrGroup } from "../groups";

// Files a merge left as they are on the default branch, although a commit of the PR's branch changed them.
export interface LeftByMerge {
  merge: string;
  paths: readonly string[];
}

export function prTitle(spec: string, group: PrGroup): string {
  const [first, ...rest] = group.phases;
  const name = first?.name ?? group.name ?? spec;
  return `${spec}: ${name}${rest.length > 0 ? ` (+${rest.length} more)` : ""}`;
}

// `newTasks`: for a phase an earlier PR carried, what is new in it.
export function prBody(specPath: string, group: PrGroup, newTasks: ReadonlyMap<string, readonly string[]> = new Map(), left: readonly LeftByMerge[] = []): string {
  const bullets = group.phases.map((phase) => `- ${newTasks.has(phase.id) ? `${phase.name}: ${newTasks.get(phase.id)?.join("; ")}` : plainWords(phase)}`);
  return [...(bullets.length > 0 ? [bullets.join("\n"), ""] : []), ...left.flatMap((merge) => [leftNote(merge), ""]), `Spec: ${specPath}/`].join("\n");
}

function leftNote({ merge, paths }: LeftByMerge): string {
  return [`Merge ${merge.slice(0, 12)} left these files as they are on the default branch, or away when it has none, though a commit here changed them. That is usually a rename or a removal on purpose:`, ...paths.map((path) => `- \`${path}\``)].join("\n");
}

function plainWords(phase: PhaseState): string {
  return phase.summary?.outcome ?? phase.summary?.goal ?? phase.name;
}
