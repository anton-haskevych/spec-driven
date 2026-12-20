import type { ReadyRow } from "../board/model";
import { resolvedPhaseKeys, rowKey } from "../board/phase-keys";
import { isOffered } from "../core/people";
import type { SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import { DEFAULT_PR_GROUP } from "../plan/docs/pr-doc";
import type { SpecLayout } from "../pr/groups";
import { phaseNeeds, shareFiles } from "../ready/ready-set";
import type { OpenQuestion } from "./run-state";

export interface Pick {
  spec: string;
  phase: string;
}

export interface PickInputs {
  ready: readonly ReadyRow[];
  nodes?: ReadonlyMap<string, SpecNode>;
  continuations?: readonly Pick[];
  accept?: (work: Pick) => boolean;
  states: ReadonlyMap<string, SpecState>;
  layouts: ReadonlyMap<string, SpecLayout>;
  busy: ReadonlySet<string>;
  // Execute workers still in ## Launched: not closed out, so their phase may not be on feat/<spec> yet.
  launched: readonly Pick[];
  unanswered: readonly OpenQuestion[];
  slots: number;
  me: string;
}

// Trees cut from main conflict on shared spec docs; lanes don't, since each merges back through feat/<spec>.
export function groupKey(spec: string, group: string | undefined, layout: SpecLayout | undefined): string {
  return layout?.mode === "spec-branch" ? `${spec}#${(group ?? DEFAULT_PR_GROUP).toUpperCase()}` : spec;
}

export function workKey(work: Pick, states: ReadonlyMap<string, SpecState>, layouts: ReadonlyMap<string, SpecLayout>): string {
  return groupKey(work.spec, phaseOf(states, work)?.edges.pr, layouts.get(work.spec));
}

export function pickRows(input: PickInputs): Pick[] {
  return firstPicks(eligiblePicks(input), input.slots);
}

export function firstPicks(queue: Iterator<Pick, void>, slots: number): Pick[] {
  const picks: Pick[] = [];
  while (picks.length < slots) {
    const work = queue.next();
    if (work.done) break;
    picks.push(work.value);
  }
  return picks;
}

function* candidates({ continuations, ready, me }: PickInputs) {
  yield* continuations ?? [];
  for (const row of ready) {
    if (row.next !== "execute" || !row.phase || row.treeBusy || row.readyIn || row.onlyOn) continue;
    if (isOffered(row.owner, me)) yield { spec: row.spec, phase: row.phase };
  }
}

export function* eligiblePicks(input: PickInputs) {
  const { states, layouts, busy, unanswered, accept } = input;
  const taken = new Set(busy);
  const considered = new Set<string>();
  for (const work of candidates(input)) {
    const key = workKey(work, states, layouts);
    if (taken.has(key) || considered.has(rowKey(work))) continue;
    considered.add(rowKey(work));
    if (phaseOf(states, work)?.code === false) continue;
    if (unanswered.some(q => q.spec === work.spec && q.phase === work.phase)) continue;
    if (waitsOnOpenLane(work, input)) continue;
    if (accept && !accept(work)) continue;
    taken.add(key);
    yield work;
  }
}

// A phase reads done at its last tick, before its handoff's merge-back --push; close-out proves it reached
// feat/<spec> (ledger: decision-cross-lane-needs-wait-for-close-out).
function waitsOnOpenLane(work: Pick, { states, nodes, launched }: PickInputs): boolean {
  if (!launched.length) return false;
  const state = states.get(work.spec);
  const phase = phaseOf(states, work);
  if (!state || !phase) return false;
  if (launched.some(out => out.spec === work.spec && state.phases.some(other => other.id === out.phase && shareFiles(phase, other)))) return true;
  if (!nodes) return launched.some(out => out.spec === work.spec && phase.edges.needs.includes(out.phase));
  const needs = phaseNeeds(state, phase, state.phases.indexOf(phase));
  const keys = resolvedPhaseKeys(needs, state, nodes);
  return launched.some(out => keys.some(({ key }) => key === rowKey(out) || key === out.spec));
}

function phaseOf(states: ReadonlyMap<string, SpecState>, work: Pick) {
  return states.get(work.spec)?.phases.find((candidate) => candidate.id === work.phase);
}
