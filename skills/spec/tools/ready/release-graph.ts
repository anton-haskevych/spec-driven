import { waitDetail } from "../core/wait-reasons";
import { needsCycle, prerequisites, type WaitsUntil } from "../core/phase-edges";
import type { PhaseState, SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import type { SpecLayout } from "../pr/groups";
import { needsOf, sameFileBlockers } from "./ready-set";
import { resolvePhaseRef, satisfies } from "./refs";

type Nodes = ReadonlyMap<string, SpecNode>;

export interface Neighbor {
  state: SpecState;
  layout: SpecLayout;
}

// Undefined: the other spec can't be read here, so what waits on it stays unknown.
export type Neighbors = (spec: string) => Neighbor | undefined;

export interface ReleaseLoop {
  // Closed: the first step is repeated at the end.
  path: string[];
  // Phases of other specs are qualified, e.g. "billing#4".
  phases: string[];
  producers: string[];
}

const FACT: Record<WaitsUntil, string> = { completed: "completion", merged: "merge", deployed: "deployment" };
const STEP = { merged: "merge ", deployed: "deploy " } as const;

function releaseOf({ layout }: Neighbor, target: PhaseState) {
  if (layout.finalPr?.phases.includes(target)) return { name: "final PR", phases: layout.finalPr.phases };
  const group = layout.groups.get(target.edges.pr ?? DEFAULT_PR_GROUP);
  return group && { name: "PR " + (target.edges.pr ?? DEFAULT_PR_GROUP), phases: group.phases };
}

function followUpWait(phase: PhaseState) {
  return phase.edges.needsMerged.length || phase.edges.needsDeployed.length
    ? phase.id + " · its release owner records the evidence once the release is verified. No worker runs it."
    : phase.id + " · assign this task to a person. The crew skips task phases.";
}

export function releaseGraph(state: SpecState, nodes: Nodes, layout: SpecLayout, neighbors: Neighbors = () => undefined) {
  const root = state.spec.name;
  const edges = new Map<string, string[]>();
  const phases = new Set<string>();
  const producers = new Map<string, string>();
  const waits: string[] = [];
  const errors: string[] = [];
  const visited = new Set<string>();
  const label = (spec: string, id: string) => spec === root ? id : spec + "#" + id;

  function release(spec: string, own: Neighbor, producer: PhaseState, until: Exclude<WaitsUntil, "completed">) {
    const id = label(spec, producer.id);
    const step = STEP[until] + id;
    const shipped = releaseOf(own, producer);
    const name = shipped && (spec === root ? "" : spec + " ") + shipped.name;
    producers.set(step, id);
    edges.set(step, name ? [name] : producer.done ? [] : [id]);
    if (shipped && name) edges.set(name, shipped.phases.filter(p => !p.done).map(p => label(spec, p.id)));
    return step;
  }

  function follow(spec: string, own: Neighbor, phase: PhaseState, ref: string, until: WaitsUntil, next: string[]) {
    const id = label(spec, phase.id);
    const detail = waitDetail(phase, ref);
    const resolved = resolvePhaseRef(ref, own.state, nodes);
    if (resolved.kind === "unknown") {
      errors.push(id + " → " + ref + " · " + resolved.reason + detail + ". Check the prerequisite.");
      return;
    }
    for (const mark of resolved.phases) {
      if (satisfies(mark, until)) continue;
      const at = mark.label.indexOf("#");
      const target = at < 0 ? spec : mark.label.slice(0, at);
      const other = target === spec ? own : target === root ? { state, layout } : neighbors(target);
      const producer = other?.state.phases.find(p => p.id === mark.label.slice(at + 1));
      if (target !== spec || !producer) waits.push(id + " → " + mark.label + " · confirm external " + FACT[until] + " with its owner" + detail);
      else if (until !== "completed") waits.push(id + " · confirm " + FACT[until] + " of " + label(spec, producer.id) + " before starting" + detail);
      else if (detail) waits.push(id + " → " + mark.label + detail);
      if (!other || !producer) continue;
      visit(target, other);
      if (until === "completed" || (until === "merged" && !producer.code)) next.push(label(target, producer.id));
      else next.push(release(target, other, producer, until));
    }
  }

  function visit(spec: string, own: Neighbor) {
    if (visited.has(spec)) return;
    visited.add(spec);
    own.state.phases.forEach((phase, index) => {
      if (phase.done) return;
      const id = label(spec, phase.id);
      const next = sameFileBlockers(own.state, phase, index).map(other => label(spec, other));
      phases.add(id);
      edges.set(id, next);
      if (spec === root && phase.pendingPush) waits.push(id + " · confirm publication of pending work");
      for (const { ref, until } of prerequisites(phase.edges, needsOf(own.state, phase))) follow(spec, own, phase, ref, until, next);
      if (spec === root && !phase.code && !phase.pendingPush) waits.push(followUpWait(phase));
    });
  }

  visit(root, { state, layout });
  return { edges, phases, producers, waits, errors };
}

export function releaseLoops(state: SpecState, nodes: Nodes, layout: SpecLayout, neighbors?: Neighbors): ReleaseLoop[] {
  const { edges, phases, producers } = releaseGraph(state, nodes, layout, neighbors);
  const loops = new Map<string, ReleaseLoop>();
  for (const { id, done } of state.phases) {
    const path = done ? undefined : needsCycle(step => edges.get(step), id);
    if (!path) continue;
    const members = [...new Set(path)].filter(step => phases.has(step));
    const key = members.toSorted().join(" ");
    if (!loops.has(key)) loops.set(key, { path, phases: members, producers: path.flatMap(step => producers.get(step) ?? []) });
  }
  return [...loops.values()];
}

export function describeLoop({ path, producers }: ReleaseLoop) {
  return "Dead end · " + path.join(" → ") + ". " + (producers.length
    ? "Separate the prerequisite release from its consumer."
    : "Check the prerequisite and shared-file order before changing either.");
}
