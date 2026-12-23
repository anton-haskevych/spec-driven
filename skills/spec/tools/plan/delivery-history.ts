import { isGateItem } from "../core/gate";
import type { Delivery, PhaseMerge } from "./docs/delivery-doc";
import type { PhaseDoc, Task } from "./docs/phase-doc";
import { prGroupOf, type PrDoc } from "./docs/pr-doc";
import { taskCommit } from "./docs/task-evidence";

// Unknown: a commit this clone can't read. It never counts as "not merged".
type Contained = "yes" | "no" | "unknown";

export interface MergeEvidence {
  onDefault(sha: string): Contained;
  inHead(sha: string, pr: { number: number; head: string }): Contained;
}

interface PhaseProof {
  phase: string;
  merge: PhaseMerge;
}

// Merged for a dependent: every task the phase has now was in a verified delivery. A task added later has no credit.
export function phaseMerged(phase: PhaseDoc): boolean {
  if (!phase.code) return !phase.retired && phase.tasks.length > 0 && phase.tasks.every((task) => task.done);
  const covered = new Set(phase.merges?.flatMap((merge) => merge.tasks));
  return phase.tasks.length > 0 && phase.tasks.every((task) => task.done && covered.has(task.id));
}

// What a PR at this head carries: the finished phases whose recorded commits it contains.
export function deliveryOf(phases: readonly PhaseDoc[], pr: { number: number; head: string; base: string }, evidence: MergeEvidence): Delivery {
  const delivered = phases.flatMap((phase) => {
    const work = finishedWork(phase, () => true);
    return work && work.commits.every((commit) => evidence.inHead(commit, pr) === "yes") ? [{ id: phase.id, ...work }] : [];
  });
  return { ...pr, phases: delivered };
}

// A later submission of the same PR adds what finished since. What it already carried stays.
export function withDelivery(doc: PrDoc, delivery: Delivery | undefined): PrDoc {
  if (!delivery || doc.number !== delivery.number) return doc;
  const kept = ownDelivery(doc)?.phases.filter((old) => !delivery.phases.some((phase) => phase.id === old.id)) ?? [];
  return { ...doc, delivery: { ...delivery, phases: [...kept, ...delivery.phases] } };
}

// Phases this merged PR is proven to have put on the default branch, without the ones that already say so.
export function mergeProofs(phases: readonly PhaseDoc[], docs: readonly PrDoc[], doc: PrDoc, evidence: MergeEvidence, endedAt?: string): PhaseProof[] {
  const { number, headRefOid: head, mergedSha } = doc;
  if (doc.state !== "merged" || number === undefined || !head || !mergedSha) return [];
  const owed = phases.filter((phase) => phase.code && !phase.retired && !phase.merges?.some((merge) => merge.number === number));
  if (owed.length === 0 || evidence.onDefault(mergedSha) !== "yes") return [];
  const contained = (sha: string) => evidence.inHead(sha, { number, head }) === "yes";
  const proof = (phase: PhaseDoc, tasks: string[]) => ({ phase: phase.id, merge: { number, head, mergedSha, tasks } });
  const delivery = ownDelivery(doc);
  if (!delivery) {
    // Merged before PRs kept their membership. Only work closed before the merge, and in its head, was in it.
    // Lanes a final PR shipped carry its number.
    const groups = new Set(docs.filter((each) => each.number === number).map((each) => each.group));
    return owed.filter((phase) => groups.has(prGroupOf(phase))).flatMap((phase) => {
      const work = finishedWork(phase, (task) => closedBefore(task, endedAt));
      return work?.commits.length && work.commits.every(contained) ? [proof(phase, work.tasks)] : [];
    });
  }
  const sameHead = delivery.head === head || contained(delivery.head);
  return owed.flatMap((phase) => {
    const carried = delivery.phases.find(({ id }) => id === phase.id);
    if (!carried || !(sameHead || (carried.commits.length > 0 && carried.commits.every(contained)))) return [];
    return [proof(phase, carried.tasks)];
  });
}

function ownDelivery(doc: PrDoc): Delivery | undefined {
  return doc.delivery?.number === doc.number ? doc.delivery : undefined;
}

function finishedWork(phase: PhaseDoc, counts: (task: Task) => boolean): { tasks: string[]; commits: string[] } | undefined {
  if (!phase.code || phase.retired || phase.tasks.length === 0) return undefined;
  if (phase.tasks.some((task) => !task.done || task.unpushed || !counts(task))) return undefined;
  const code = phase.tasks.filter((task) => !task.gate && !isGateItem(task.text));
  const commits = code.map(taskCommit);
  if (commits.some((commit) => commit === undefined)) return undefined;
  return { tasks: phase.tasks.map((task) => task.id), commits: [...new Set(commits.filter((commit) => commit !== undefined))] };
}

function closedBefore(task: Task, endedAt: string | undefined): boolean {
  return endedAt !== undefined && task.doneAt !== undefined && Date.parse(task.doneAt) < Date.parse(endedAt);
}
