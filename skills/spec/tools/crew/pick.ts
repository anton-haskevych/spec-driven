import type { ReadyRow } from "../board/model";
import { resolvedPhaseKeys } from "../board/phase-keys";
import { rowKey } from "../core/row-key";
import { isOffered } from "../core/people";
import type { SpecState } from "../core/spec-state";
import { overlapsAmong } from "../graph/overlap";
import type { SpecNode } from "../graph/nodes";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import type { SpecLayout } from "../pr/groups";
import { phaseNeeds, shareFiles } from "../ready/ready-set";
import { whyNoWorker, type StartedBy } from "../ready/who-runs";
import type { Placing } from "./rules/cloud-places";
import type { CrewTerms } from "./scope";

export interface Pick {
  spec: string;
  phase: string;
  // Every task is done. Only its work still has to arrive: on the shared branch, or a setup's documents on main.
  mergeBack?: true;
}

// Work a dependent phase needs on the shared branch first, and why it cannot be counted on yet.
export interface AwaitedWork extends Pick {
  reason: string;
}

export type PassedOver = { kind: "lane"; key: string } | { kind: "no worker"; by: StartedBy } | { kind: "question" } | { kind: "merge-back"; of: AwaitedWork };

export interface PickInputs {
  gap?: import("../plan/previous-delivery").DeliveryGap;
  ready: readonly ReadyRow[];
  nodes?: ReadonlyMap<string, SpecNode>;
  continuations?: readonly Pick[];
  // Somebody named the phase that is asked about.
  isNamed?: boolean;
  accept?: (work: Pick) => boolean;
  // Told why a candidate is passed over. "accept" gives its own reasons.
  passedOver?: (work: Pick, why: PassedOver) => void;
  states: ReadonlyMap<string, SpecState>;
  layouts: ReadonlyMap<string, SpecLayout>;
  busy: ReadonlySet<string>;
  board?: { active: readonly (Pick & { cwd?: string | undefined })[]; joined: ReadonlySet<string>; handoffs?: ReadonlyMap<string, string> | undefined };
  awaited: readonly AwaitedWork[];
  unanswered: CrewTerms["unanswered"];
  slots: number;
  me: string;
}

// Without independent checkout and publication evidence, trees cut from main share spec documents.
export function groupKey(spec: string, group: string | undefined, layout: SpecLayout | undefined, separate = false): string {
  return separate || layout?.mode === "spec-branch" ? `${spec}#${(group ?? DEFAULT_PR_GROUP).toUpperCase()}` : spec;
}

export function workKey(work: Pick, states: ReadonlyMap<string, SpecState>, layouts: ReadonlyMap<string, SpecLayout>, gap?: PickInputs["gap"]): string {
  if (hasOwnPlace(work, layouts)) return `${work.spec}#work/${work.phase}`;
  return groupKey(work.spec, phaseOf(states, work)?.edges.pr, layouts.get(work.spec), gap?.spec === work.spec && gap.verifiedLayout);
}

const hasOwnPlace = ({ spec, phase }: Pick, layouts: PickInputs["layouts"]): boolean => layouts.get(spec)?.ownPlaces.has(phase) === true;

// As many as there are slots, or for as long as there is room.
export function firstPicks(queue: Iterator<Pick, void>, slots: number | (() => boolean)): Pick[] {
  const picks: Pick[] = [];
  while (typeof slots === "number" ? picks.length < slots : slots()) {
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
  const { mayStart } = startJudge(input);
  for (const work of candidates(input)) if (mayStart(work)) yield work;
}

// For a crew that also builds in the cloud. Whoever finds no place now stays in the queue, and goes before the others when
// one is free. So this can say that nobody is next, and name somebody later.
export function placedPicks({ accept = () => true, ...input }: PickInputs, places: Placing): Iterator<Pick, void> {
  const judge = startJudge({ ...input, accept: (work) => accept(work) && (places.take(work), true) });
  const left = new Set(candidates(input));
  return {
    next() {
      for (const work of left) {
        // It would wait for a place here that it never takes.
        if (judge.hasNoWorker(work)) { left.delete(work); continue; }
        if (!judge.isLaneFree(work) || !places.fits(work)) continue;
        left.delete(work);
        if (judge.mayStart(work)) return { done: false, value: work };
      }
      return { done: true, value: undefined };
    },
  };
}

function startJudge(input: PickInputs) {
  const { states, layouts, busy, unanswered, accept } = input;
  const pass = (work: Pick, why: PassedOver) => input.passedOver?.(work, why);
  const taken = new Set(busy);
  const reserved = [...input.board?.active ?? []];
  const considered = new Set<string>();
  const goesOn = new Set(input.continuations?.map(rowKey));
  const overlapsOf = input.nodes && overlapsAmong(input.nodes);
  const laneOf = (work: Pick) => workKey(work, states, layouts, input.gap);
  const isLaneFree = (work: Pick) => {
    if (!input.board) return !taken.has(laneOf(work));
    if (!reserved.every(other => independent(work, other, input))) return false;
    const others = new Set(reserved.map(w => w.spec));
    others.delete(work.spec);
    return !others.size || !overlapsOf?.(work.spec, others).length;
  };
  const startedBy = (work: Pick) => input.isNamed || goesOn.has(rowKey(work)) ? "named" : "itself";
  function hasNoWorker(work: Pick): boolean {
    const phase = phaseOf(states, work);
    return phase !== undefined && whyNoWorker(work.spec, phase, { place: "here", by: startedBy(work) }) !== undefined;
  }
  function mayStart(work: Pick): boolean {
    const key = laneOf(work);
    if (considered.has(rowKey(work))) return false;
    if (!isLaneFree(work)) {
      pass(work, { kind: "lane", key });
      return false;
    }
    considered.add(rowKey(work));
    // Two finished phases that share files would otherwise wait for each other.
    const waitsFor = work.mergeBack ? undefined : openLaneAhead(work, input);
    const why: PassedOver | undefined = hasNoWorker(work) ? { kind: "no worker", by: startedBy(work) }
      : unanswered.some(q => q.spec === work.spec && q.phase === work.phase) ? { kind: "question" }
        : waitsFor && { kind: "merge-back", of: waitsFor };
    if (why) {
      pass(work, why);
      return false;
    }
    if (accept && !accept(work)) return false;
    taken.add(key);
    if (input.board) reserved.push({ ...work, cwd: checkout(work, input) });
    return true;
  }
  return { mayStart, isLaneFree, hasNoWorker };
}

function checkout(work: Pick, { board, ready }: PickInputs) {
  if (!board) return;
  const path = board.handoffs?.get(rowKey(work));
  if (path) return path;
  const target = ready.find(row => row.spec === work.spec && row.phase === work.phase)?.target;
  return target && ("workspace" in target ? target.workspace : target.newWorktree);
}

function independent(work: Pick, other: Pick & { cwd?: string | undefined }, input: PickInputs) {
  const path = checkout(work, input);
  if (path && other.cwd && (path === other.cwd || path.endsWith("/" + other.cwd) || other.cwd.endsWith("/" + path))) return false;
  const phase = phaseOf(input.states, work), peer = phaseOf(input.states, other);
  if (work.spec === other.spec && (hasOwnPlace(work, input.layouts) || hasOwnPlace(other, input.layouts)))
    return !!phase && !!peer && phase !== peer && !shareFiles(phase, peer);
  const layout = input.layouts.get(work.spec);
  const branch = phase?.edges.pr && layout?.groups.get(phase.edges.pr)?.branch;
  const second = peer?.edges.pr && input.layouts.get(other.spec)?.groups.get(peer.edges.pr)?.branch;
  if (branch && branch === second) return false;
  if (work.spec !== other.spec) return true;
  return !!(path && other.cwd && branch && second && layout?.mode === "per-group" && !layout.ungrouped.length
    && input.gap?.spec !== work.spec && input.board?.joined.has(work.spec) && !shareFiles(phase, peer));
}

// A phase reads done at its last tick, before its handoff's merge-back --push.
function openLaneAhead(work: Pick, { states, nodes, awaited }: PickInputs): AwaitedWork | undefined {
  const launched = awaited.filter(out => rowKey(out) !== rowKey(work));
  if (!launched.length) return;
  const state = states.get(work.spec);
  const phase = phaseOf(states, work);
  if (!state || !phase) return;
  const sibling = launched.find(out => out.spec === work.spec && state.phases.some(other => other.id === out.phase && shareFiles(phase, other)));
  if (sibling) return sibling;
  if (!nodes) return launched.find(out => out.spec === work.spec && phase.edges.needs.includes(out.phase));
  const needs = phaseNeeds(state, phase, state.phases.indexOf(phase));
  const keys = resolvedPhaseKeys(needs, state, nodes);
  return launched.find(out => keys.some(({ key }) => key === rowKey(out) || key === out.spec));
}

function phaseOf(states: ReadonlyMap<string, SpecState>, work: Pick) {
  return states.get(work.spec)?.phases.find((candidate) => candidate.id === work.phase);
}
