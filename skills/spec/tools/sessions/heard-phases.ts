import type { PhaseShape } from "../plan/plan-diff";

// A phase as a session last heard it. It is stored, and older versions store it too: they leave `details` out and write
// the whole row again, so a phase without them says nothing about them.
export interface PhaseHeard {
  pr?: string;
  // All three kinds of wait together, as older versions compare them.
  needs: string[];
  // A digest of each task's words and of each answer.
  tasks: Record<string, string>;
  answers: Record<string, string>;
  progress: Progress;
  // Work outside the repository. It is never "on main".
  isTask?: true;
  details?: PhaseDetails;
}

// The outcome is a digest here.
export type PhaseDetails = Omit<PhaseShape, "id" | "pr" | "tasks">;

// How far a phase is. Each step includes the ones before it.
export type Progress = "open" | "finished" | "on main" | "deployed";

type Phases = Readonly<Record<string, PhaseHeard>>;

// Both sides of a comparison. Details count for a phase only when both have them, or an old row would make news of each.
export function comparable(was: Phases, is: Phases): [PhaseShape[], PhaseShape[]] {
  const hasDetails = (id: string) => was[id]?.details !== undefined && is[id]?.details !== undefined;
  const shapes = (phases: Phases) => Object.entries(phases).map(([id, { pr, needs, tasks, details }]): PhaseShape =>
    ({ id, pr, needs, ...(hasDetails(id) && details), tasks: Object.entries(tasks).map(([task, text]) => ({ id: task, text })) }));
  return [shapes(was), shapes(is)];
}
