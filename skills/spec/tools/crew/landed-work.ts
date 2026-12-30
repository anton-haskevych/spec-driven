import type { Unread } from "../runtime/liveness";

// `finish`: a setup or check phase whose documents are not on main, or whose branch is not on origin.
export type MissingWork = "tasks" | "merge-back" | "finish";

// The one answer to "did this phase's work reach the shared branch?". Never stored: later work can change it.
export type LandedWork =
  | { kind: "landed" }
  | { kind: "unfinished"; missing: MissingWork }
  | { kind: "unknown"; reason: string };

export interface PhaseCommits {
  spec: string;
  phase: string;
  done: boolean;
  unpushed: boolean;
  // Its PR is merged, or it has no code to land.
  shipped: boolean;
  recorded: readonly string[];
  // Its newest closed launch. Without `endHead` nobody can say what that worker made.
  closed?: { endHead?: string };
}

export type OnBranch = boolean | Unread;

export interface ReachedCommits {
  commit(sha: string): OnBranch;
  // Every commit made in that folder up to this head, whichever worker made it.
  launch(endHead: string): OnBranch;
}

export function hasLanded(phase: PhaseCommits, reached: ReachedCommits): LandedWork {
  const { done, unpushed, shipped, recorded, closed } = phase;
  if (!done || unpushed) return { kind: "unfinished", missing: "tasks" };
  if (shipped) return { kind: "landed" };
  // A fix can follow the last tick, so the recorded commits alone are not enough.
  const answers = [...recorded.map(sha => reached.commit(sha)), ...closed?.endHead ? [reached.launch(closed.endHead)] : []];
  if (answers.includes(false)) return { kind: "unfinished", missing: "merge-back" };
  const unread = answers.find(answer => typeof answer === "object");
  if (unread) return { kind: "unknown", reason: unread.unread };
  // Older plans recorded no commits. They count as landed unless a launch is left that nobody can account for.
  if (closed && !answers.length) return { kind: "unknown", reason: "no commit was recorded for it, and the folder of its last worker cannot be read" };
  return { kind: "landed" };
}

// Whether a phase whose worker ended is started again. A worker that was told to stop is a person's choice.
export function offerAgain(landed: LandedWork, toldToStop = false): boolean {
  return landed.kind === "unfinished" && !toldToStop;
}

export interface UnlandedPhase {
  spec: string;
  phase: string;
  landed: Exclude<LandedWork, { kind: "landed" }>;
}

// Done phases that dependents still wait for.
export function unlandedPhases(phases: readonly PhaseCommits[], reached: ReachedCommits): UnlandedPhase[] {
  return phases.filter(({ done }) => done).flatMap(entry => {
    const landed = hasLanded(entry, reached);
    return landed.kind === "landed" ? [] : [{ spec: entry.spec, phase: entry.phase, landed }];
  });
}

export function unlandedReason(spec: string, landed: Exclude<LandedWork, { kind: "landed" }>): string {
  if (landed.kind === "unknown") return "cannot tell whether all of its work arrived: " + landed.reason + ". Checked again on the next tick. Nothing to do.";
  if (landed.missing === "finish") return "its documents are not on main, or its branch is not on origin. Next: spec.ts finish " + spec + " from its folder.";
  return "its commits have not reached the shared branch. Next: spec.ts merge-back " + spec + " --push from its folder.";
}
