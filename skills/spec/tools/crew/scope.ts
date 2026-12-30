import { isOffered, ownerOf } from "../core/people";
import { hasFinishedStatus, type SpecNode } from "../graph/nodes";
import type { SpecLayout } from "../pr/groups";

// What a decision needs to know of a crew, wherever the crew is kept.
export interface CrewTerms {
  // Without one it runs the whole board.
  spec?: string;
  runner?: string;
  state?: string;
  // Phases with an open question that is on no board.
  unanswered: readonly { spec: string; phase: string }[];
}

export type CrewScope = { spec: string } | { overseen: ReadonlySet<string> };

interface ScopedWorld {
  ready: ReadonlyArray<{ spec: string }>;
  questions?: ReadonlyArray<{ spec: string }>;
}

// A spec in spec-branch mode belongs to its overseer even after its run ended: its lanes merge back, the board crew's don't.
export function boardScope(runs: readonly Pick<CrewTerms, "spec">[], layouts: ReadonlyMap<string, SpecLayout>): { overseen: ReadonlySet<string> } {
  const inMode = [...layouts].filter(([, layout]) => layout.mode === "spec-branch").map(([spec]) => spec);
  return { overseen: new Set([...runs.flatMap((run) => run.spec ?? []), ...inMode]) };
}

export function boardSpecOffered(node: SpecNode, runner: string) {
  return isOffered(ownerOf(node.meta), runner) && node.status !== "paused" && !hasFinishedStatus(node) && !node.meta.stale;
}

export function inScope(spec: string, scope: CrewScope): boolean {
  return "spec" in scope ? spec === scope.spec : !scope.overseen.has(spec);
}

export function scopeWorld<World extends ScopedWorld>(world: World, scope: CrewScope): World {
  if ("overseen" in scope && scope.overseen.size === 0) return world;
  const kept = <Row extends { spec: string }>(rows: readonly Row[]) => rows.filter((row) => inScope(row.spec, scope));
  return { ...world, ready: kept(world.ready), ...(world.questions ? { questions: kept(world.questions) } : {}) };
}

export function isRunOpen(run: Pick<CrewTerms, "state">): boolean {
  return run.state === "running";
}

// How this crew's overseer begins a command that changes the plan. Only a crew of one spec names it.
export const directCommand = (crew: string | undefined): string => `crew direct ${crew === undefined ? "" : `--spec ${crew} `}`;
