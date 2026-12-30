// What a phase's session may do, from facts that the pack and the crew's record already have.
export type PhaseWork = "code" | "evidence" | "merge-back" | "correction" | "handoff";

export interface ExecuteJob {
  // Its crew sent it. Then it hands back to its overseer and has no say about the PR.
  assigned: boolean;
  work: PhaseWork;
}

// Of an assigned worker's launch.
export interface LaunchPurpose {
  mergeBack?: true;
  // Which review of the PR it was sent for.
  review?: string;
}

interface Facts {
  phase: { done: boolean; code: boolean };
  ready: boolean;
  // Undefined for a session that nobody sent.
  sentFor?: LaunchPurpose;
}

export type JobChoice = { job: ExecuteJob } | { conflict: string } | undefined;

const SENT_FOR = { correction: "a review's corrections", "merge-back": "the merge back alone", handoff: "the handoff alone" } as const;

export function chooseJob({ phase, ready, sentFor }: Facts): JobChoice {
  const assigned = sentFor !== undefined;
  // Without code there is nothing to merge back. What is left is the handoff.
  const limited = sentFor?.review ? "correction" : sentFor?.mergeBack ? phase.code ? "merge-back" : "handoff" : undefined;
  if (phase.done) return assigned ? { job: { assigned, work: limited ?? "handoff" } } : undefined;
  if (limited) return { conflict: `Stop: this worker was sent for ${SENT_FOR[limited]}, and the phase has open tasks again. Claim nothing, change nothing and report this to the overseer.` };
  return ready ? { job: { assigned, work: phase.code ? "code" : "evidence" } } : undefined;
}
