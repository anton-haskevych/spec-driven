import { isGateItem } from "../core/gate";
import type { Delivery, DeliveredPhase, PhaseMerge } from "./docs/delivery-doc";
import type { PhaseDoc, Task } from "./docs/phase-doc";
import { prGroupOf, type PrDoc } from "./docs/pr-doc";
import { taskBranch, taskCommit } from "./docs/task-evidence";
import { NO_PRS, type SpecPrs } from "./spec-prs";

// Unknown: a commit this clone can't read. It never counts as "not merged".
export type Contained = "yes" | "no" | "unknown";

export interface MergeEvidence {
  onDefault(sha: string): Contained;
  inHead(sha: string, pr: { number: number; head: string }): Contained;
  // This commit has everything of the PR, and no code that neither the PR nor the default branch has.
  addsNoCode(sha: string, pr: { head: string }): Contained;
}

// It starts no process. The plan of a board write, which runs again with each lost race, takes only this.
export type Kept<Evidence> = Evidence & { readonly neverAsks: true };

interface PhaseProof {
  phase: string;
  merge: PhaseMerge;
}

// The work no verified merge has carried yet. A check or an approval has nothing to merge.
export function uncoveredTasks(phase: PhaseDoc): Task[] {
  const covered = coveredIds(phase);
  return phase.tasks.filter((task) => !covered.has(task.id) && !task.gate && !isGateItem(task.text));
}

// Merged for a dependent: the phase is finished and verified merges carried all its work. A task added later has no credit.
export function phaseMerged(phase: PhaseDoc): boolean {
  if (phase.retired || !phase.tasks.every((task) => task.done && !task.unpushed)) return false;
  if (!phase.code) return phase.tasks.length > 0;
  return !!phase.merges?.length && uncoveredTasks(phase).length === 0;
}

export type HeadEvidence = Pick<MergeEvidence, "inHead">;

// Without evidence a finished task is taken for shipped, unless it was ticked on the branch after its PR was merged.
export function shipment(phase: PhaseDoc, prs: SpecPrs, evidence?: HeadEvidence): "shipped" | "owed" | "unknown" {
  if (phase.deployed !== undefined) return "shipped";
  const waiting = uncoveredTasks(phase).filter(task => task.done);
  if (phase.merges?.length && !waiting.length) return "shipped";
  const { docs } = prs, doc = docs.find(each => each.group === prGroupOf(phase));
  if (doc?.state !== "merged") return "owed";
  const commits = waiting.flatMap(task => taskCommit(task) ?? []);
  if (!commits.length) return "shipped";
  if (phase.merges?.length) return "owed";

  // A final PR's lane copies lack the head. A lane that sat out a later release still names its earlier merge.
  const same = docs.filter(each => each.state === "merged" && each.number === doc.number && each.mergedSha === doc.mergedSha);
  const membership = same.map(ownDelivery).find(Boolean);
  if (membership) {
    const submitted = membership.phases.find(each => each.id === phase.id);
    return waiting.every(task => !taskCommit(task) || submitted?.tasks.includes(task.id)) ? "shipped" : "owed";
  }
  if (!evidence && waiting.some(task => taskBranch(task) === doc.branch && isTickedAfter(task, doc, prs))) return "owed";
  const head = same.find(each => each.headRefOid)?.headRefOid;
  if (!head || !doc.number || !evidence) return same.length > 1 ? "unknown" : "shipped";
  const pr = { number: doc.number, head };
  const answers = commits.map(commit => evidence.inHead(commit, pr));
  if (answers.includes("unknown")) return "unknown";
  return answers.includes("no") ? "owed" : "shipped";
}

export function phaseShipped(phase: PhaseDoc, prs: SpecPrs = NO_PRS, evidence?: HeadEvidence): boolean {
  return shipment(phase, prs, evidence) === "shipped";
}

// What a PR at this head carries: the finished phases, with the work no earlier release carried.
export function deliveryOf(phases: readonly PhaseDoc[], pr: { number: number; head: string; base: string }, evidence: Pick<MergeEvidence, "inHead">): Delivery {
  const delivered = phases.flatMap((phase) => {
    const work = finishedWork(phase);
    return work && work.commits.every((commit) => evidence.inHead(commit, pr) === "yes") ? [work] : [];
  });
  return { ...pr, phases: delivered };
}

// A later submission of the same PR adds what finished since. What it already carried stays.
export function withDelivery(doc: PrDoc, delivery: Delivery | undefined): PrDoc {
  if (!delivery || doc.number !== delivery.number) return doc;
  const kept = ownDelivery(doc)?.phases.filter((old) => !delivery.phases.some((phase) => phase.id === old.id)) ?? [];
  return { ...doc, delivery: { ...delivery, phases: [...kept, ...delivery.phases] } };
}

// What this merged PR is proven to have put on the default branch, without what a proof already says.
export function mergeProofs(phases: readonly PhaseDoc[], docs: readonly PrDoc[], doc: PrDoc, evidence: MergeEvidence): PhaseProof[] {
  const { number, headRefOid: head, mergedSha } = doc;
  if (doc.state !== "merged" || number === undefined || !head || !mergedSha) return [];
  const owed = phases.filter((phase) => phase.code && !phase.retired && phase.tasks.some((task) => task.done && !coveredIds(phase).has(task.id)));
  if (owed.length === 0) return [];
  const contained = (sha: string) => evidence.inHead(sha, { number, head }) === "yes";
  const delivery = ownDelivery(doc);
  // Lanes a final PR shipped carry its number.
  const groups = new Set(docs.filter((each) => each.number === number).map((each) => each.group));
  const proofs = owed.flatMap((phase) => {
    const covered = coveredIds(phase);
    const carried = delivery?.phases.find(({ id }) => id === phase.id);
    const submitted = carried && delivery && stillHolds(carried, delivery, head, contained)
      ? carried.tasks.filter(id => matchesSubmission(phase, id, carried)) : [];
    const own = groups.has(prGroupOf(phase)) ? uncoveredTasks(phase).filter((task) => task.done && !task.unpushed && carriedIn(task, { number, head }, evidence)).map(({ id }) => id) : [];
    const tasks = [...new Set([...submitted, ...own])].filter((id) => !covered.has(id));
    return tasks.length ? [{ phase: phase.id, merge: { number, head, mergedSha, tasks } }] : [];
  });
  return proofs.length && evidence.onDefault(mergedSha) === "yes" ? proofs : [];
}

// What the next PR is about: these phases without the finished ones that shipped before. A deployed phase owes nothing,
// also with an open task: that is a mistake in the plan, which the doctor names.
export function phasesToShip<T extends { id: string }>(phases: readonly T[], plan: { phases: readonly PhaseDoc[] } | undefined, prs: SpecPrs = NO_PRS, evidence?: HeadEvidence): T[] {
  return phases.filter(({ id }) => {
    const phase = plan?.phases.find((each) => each.id === id);
    return !phase || (phase.deployed === undefined && !phase.tasks.every((task) => task.done)) || !phaseShipped(phase, prs, evidence);
  });
}

// Finished phases only the group's PR document calls shipped: nothing on the phase would say so once that is replaced.
export function unprovenShipped(phase: PhaseDoc, prs: SpecPrs, evidence?: HeadEvidence): boolean {
  if (!phase.code || phase.retired || phase.deployed !== undefined || !phase.tasks.every((task) => task.done) || uncoveredTasks(phase).length === 0) return false;
  const doc = prs.docs.find((each) => each.group === prGroupOf(phase));
  const later = doc !== undefined && phase.tasks.some((task) => isTickedAfter(task, doc, prs));
  return !later && phaseShipped(phase, prs, evidence);
}

// A day on a document is the one of whoever wrote it, and a tick has a time in UTC. So the day has to be over everywhere.
const OVER_EVERYWHERE_MS = 36 * 60 * 60_000;

function isTickedAfter({ doneAt }: Task, { number, mergedAt: day }: PrDoc, { mergedAt }: SpecPrs): boolean {
  if (doneAt === undefined) return false;
  const exact = number === undefined ? undefined : mergedAt.get(number);
  return Date.parse(doneAt) >= (exact === undefined ? Date.parse(day ?? "") + OVER_EVERYWHERE_MS : Date.parse(exact));
}

function matchesSubmission(phase: PhaseDoc, id: string, carried: DeliveredPhase): boolean {
  const task = phase.tasks.find(task => task.id === id);
  if (!task?.done || task.unpushed) return false;
  const commit = taskCommit(task);
  return task.gate || isGateItem(task.text) || (commit !== undefined && carried.commits.includes(commit));
}

function stillHolds(carried: DeliveredPhase, delivery: Delivery, head: string, contained: (sha: string) => boolean): boolean {
  return delivery.head === head || contained(delivery.head) || (carried.commits.length > 0 && carried.commits.every(contained));
}

// However late it was ticked. A tick made on the restarted branch names a commit that the PR never had.
function carriedIn(task: Task, pr: { number: number; head: string }, evidence: MergeEvidence): boolean {
  const commit = taskCommit(task);
  return commit !== undefined && (evidence.inHead(commit, pr) === "yes" || evidence.addsNoCode(commit, pr) === "yes");
}

function coveredIds(phase: PhaseDoc): Set<string> {
  return new Set(phase.merges?.flatMap((merge) => merge.tasks));
}

function ownDelivery(doc: PrDoc): Delivery | undefined {
  return doc.delivery?.number === doc.number ? doc.delivery : undefined;
}

function finishedWork(phase: PhaseDoc): DeliveredPhase | undefined {
  if (!phase.code || phase.retired || phase.tasks.length === 0 || phase.tasks.some((task) => !task.done || task.unpushed)) return undefined;
  const waiting = uncoveredTasks(phase);
  if (phase.merges?.length && waiting.length === 0) return undefined;
  const commits = waiting.flatMap((task) => taskCommit(task) ?? []);
  if (commits.length < waiting.length) return undefined;
  const covered = coveredIds(phase);
  return { id: phase.id, tasks: phase.tasks.map((task) => task.id).filter((id) => !covered.has(id)), commits: [...new Set(commits)] };
}
