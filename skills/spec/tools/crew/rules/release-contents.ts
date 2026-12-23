import type { DeliveredPhase } from "../../plan/docs/delivery-doc";
import type { BranchChange } from "./branch-changes";

export interface ReleasePhase extends DeliveredPhase {
  done: boolean;
  // Every task it has now is already on the default branch.
  shipped: boolean;
  // Whether the candidate holds its work. `unknown` says why nobody can tell.
  onBranch: "all" | "some" | "none" | { unknown: string };
  // An unanswered question about it.
  question?: string;
}

export interface ReleaseFacts {
  // Every phase that ships through this branch, unfinished ones too.
  phases: readonly ReleasePhase[];
  changes: readonly BranchChange[];
  // Differing paths no commit of the candidate explains, and changes a merge threw away.
  unexplained: readonly string[];
  dropped: readonly string[];
  // Who can still push to the branch.
  writers: readonly { phase: string; session: string }[];
  known?: { number: number; state: string };
}

export type ReleaseContents =
  | { kind: "eligible"; phases: DeliveredPhase[]; leftOut: string[] }
  | { kind: "blocked"; by: { phase: string; reason: string }[] }
  | { kind: "nothing-new" }
  | { kind: "reconcile"; reason: string; lane?: string };

// What a release of this branch would contain now. Anything it can't tell is an answer of its own, never a phase left out.
export function releaseContents(facts: ReleaseFacts): ReleaseContents {
  const { phases, changes, known } = facts;
  if (known) return { kind: "reconcile", reason: `PR #${known.number} (${known.state}) already covers this branch` };
  const by = blockers(facts);
  if (by.length > 0) return { kind: "blocked", by };
  const unclear = unclearIn(facts);
  if (unclear) return unclear;
  const ships = phases.filter((phase) => phase.done && !phase.shipped && phase.onBranch === "all");
  if (ships.length === 0 || changes.length === 0) return { kind: "nothing-new" };
  return {
    kind: "eligible",
    phases: ships.map(({ id, tasks, commits }) => ({ id, tasks, commits })),
    leftOut: phases.filter((phase) => !phase.shipped && !ships.includes(phase)).map(({ id }) => id),
  };
}

function blockers({ phases, writers }: ReleaseFacts): { phase: string; reason: string }[] {
  return [
    ...writers.map(({ phase, session }) => ({ phase, reason: `${session} can still push to the branch; wait for its handoff` })),
    ...phases.filter(({ shipped }) => !shipped).flatMap(({ id, done, onBranch, question }) => {
      if (onBranch === "none" || typeof onBranch === "object") return [];
      if (!done) return [{ phase: id, reason: "it is unfinished and part of it is on the branch; finish it first" }];
      if (onBranch === "some") return [{ phase: id, reason: "it is finished, but part of it was never merged back" }];
      return question ? [{ phase: id, reason: `it waits for an answer to "${question}"` }] : [];
    }),
  ];
}

function unclearIn({ phases, changes, unexplained, dropped }: ReleaseFacts): ReleaseContents | undefined {
  for (const { id, shipped, onBranch } of phases)
    if (!shipped && typeof onBranch === "object") return { kind: "reconcile", reason: `phase ${id}: ${onBranch.unknown}` };
  const ids = new Set(phases.map(({ id }) => id));
  for (const { commit, paths, owner } of changes) {
    if (owner === "sitter") continue;
    const what = `commit ${commit.slice(0, 7)} changes ${some(paths)}`;
    if ("unclear" in owner) return { kind: "reconcile", reason: `${what}: ${owner.unclear}`, ...(owner.lane && { lane: owner.lane }) };
    if (!ids.has(owner.phase)) return { kind: "reconcile", reason: `${what} for phase ${owner.phase}, which doesn't ship through this branch` };
  }
  if (unexplained.length > 0) return { kind: "reconcile", reason: `no commit on the branch explains the change in ${some(unexplained)}` };
  if (dropped.length > 0) return { kind: "reconcile", reason: `a merge put ${some(dropped)} back as it is on the default branch, although a commit changed it` };
  return undefined;
}

const SHOWN = 3;

function some(paths: readonly string[]): string {
  const rest = paths.length - SHOWN;
  return paths.slice(0, SHOWN).join(", ") + (rest > 0 ? ` and ${rest} more` : "");
}
