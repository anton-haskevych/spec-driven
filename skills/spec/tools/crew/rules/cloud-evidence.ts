import { isCode, phaseWork, type WorkKind } from "../../core/work-kind";
import type { PhaseDoc, Task } from "../../plan/docs/phase-doc";
import { taskCommit } from "../../plan/docs/task-evidence";
import type { Worker } from "./crews";

// Setup and checks are closed with what the worker saw. Its crew writes that on the board, in one line with the day and the commit.

// Without a kind an older version sent it, and those sent only code.
export const closesWithEvidence = (work: WorkKind | undefined): work is WorkKind => work !== undefined && !isCode(work);

const from = (sha: string) => `commit ${sha.slice(0, 7)}`;

export function evidenceLine({ saw, sha }: { saw: string; sha: string }, day: string): string {
  const line = saw.trim().replace(/\s+/g, " ");
  // Evidence that begins like a commit is read as the commit that closed code.
  return `${taskCommit({ evidence: line }) ? "Seen: " : ""}${line} · cloud worker, ${day}, ${from(sha)}`;
}

export const isClosedWith = ({ evidence }: Pick<Task, "evidence">, sha: string): boolean => evidence?.endsWith(from(sha)) === true;

export type KindOf = Pick<PhaseDoc, "id"> & Partial<Pick<PhaseDoc, "work" | "code">>;

// Why what it saw closes nothing any more. Code is told apart by the tick itself.
export function changedKind({ spec, target, launch }: Pick<Worker, "spec" | "target" | "launch">, phases: readonly KindOf[] | undefined): string | undefined {
  const sentFor = launch?.work, phase = phases?.find(({ id }) => id === target);
  if (!closesWithEvidence(sentFor) || !phase) return undefined;
  const now = phaseWork(phase);
  return now === sentFor ? undefined
    : `it was sent for ${sentFor} work and phase ${target} ${now ? `is ${now} work now` : "has no kind now"}, so what it saw closes nothing. Next: set the kind back when that was a mistake, else end it in the cloud with crew launch execute ${spec} ${target}`;
}
