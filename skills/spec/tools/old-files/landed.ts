import type { ChangePlanners } from "../record/next-group";
import { blobVersion } from "../record/document";
import { planWrites, type Validate } from "../record/plan-writes";
import type { RecordView } from "../record/view";
import type { SavedChange } from "../record/unsent";

// Versions up to 2.101 kept a change when the answer to its push got lost, and nothing on the board says whose it is. Its
// commit shows it: planned on the board before that commit, the change gives the documents the commit has.

// One commit of the board.
export interface BoardStep {
  // In whole seconds, by the clock of whoever made it.
  second: number;
  before(): RecordView;
  // The version of a document right after it.
  version(path: string): string | undefined;
}

export interface Planning { planners: ChangePlanners; validate: Validate }

export type HasLanded = (change: SavedChange & { madeAt: number }) => boolean;

// Ask in the order the changes were made. A commit proves one change, so the same text added twice counts twice.
export function landedIn(steps: readonly BoardStep[], { planners, validate }: Planning): HasLanded {
  const used = new Set<BoardStep>();
  return ({ command, args, actor, madeAt }) => {
    const plan = planners[command]?.(args, actor);
    const proof = plan && steps.find((step) => {
      if (used.has(step) || step.second < Math.floor(madeAt / 1000)) return false;
      const before = step.before(), planned = plan(before);
      const written = "ops" in planned ? planWrites(before, planned.ops, validate) : undefined;
      return written?.kind === "planned" && written.changes.length > 0
        && written.changes.every(({ path, text }) => step.version(path) === (text === undefined ? undefined : blobVersion(text)));
    });
    if (proof) used.add(proof);
    return proof !== undefined;
  };
}
