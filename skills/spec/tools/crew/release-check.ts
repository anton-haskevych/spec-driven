import { phaseWork } from "../core/work-kind";
import type { PhaseState, SpecState } from "../core/spec-state";
import { uncoveredTasks } from "../plan/delivery-history";
import { waitsForRelease } from "../plan/docs/release-checks";
import { prGroupOf } from "../plan/docs/pr-doc";
import { mergeWaits, type OwedMerge } from "../plan/merge-proof";
import type { PlanSource } from "../plan/read-plans";
import type { SpecNode } from "../graph/nodes";
import type { SpecLayout } from "../pr/groups";
import { readySet } from "../ready/ready-set";
import { describeLoop, releaseLoops } from "../ready/release-graph";
import { refusalText, whyNoWorker } from "../ready/who-runs";
import type { Hold } from "./holds";

export interface ReleaseWorld {
  gap?: import("../plan/previous-delivery").DeliveryGap;
  states: ReadonlyMap<string, SpecState>;
  layouts: ReadonlyMap<string, SpecLayout>;
  nodes?: ReadonlyMap<string, SpecNode>;
  plans?: Pick<PlanSource, "joined" | "prs">;
  owedMerges?: readonly OwedMerge[];
}

export interface ReleaseLoopLine {
  phases: ReadonlySet<string>;
  line: string;
}

// Waits this layout can never end. They hold only the phases on them; the ready set already leaves those out.
export function releaseLoopLines(world: ReleaseWorld, spec: string, holds: readonly Hold[]): ReleaseLoopLine[] {
  const state = world.states.get(spec);
  const layout = world.layouts.get(spec);
  if (!state || !layout || !world.nodes) return [];
  const neighbors = (name: string) => {
    const other = world.states.get(name);
    const own = world.layouts.get(name);
    return other && own ? { state: other, layout: own } : undefined;
  };
  return releaseLoops(state, world.nodes, layout, neighbors).flatMap((loop) => {
    const involved = new Set([...loop.phases, ...loop.producers]);
    if (world.gap?.spec === spec && [...involved].some(id => world.gap?.phases.has(id))) return [];
    const assigned = [...involved].filter((id) => holds.some(({ target }) => target.kind === "execute" && target.spec === spec && target.id === id));
    const first = assigned.length ? ` Phase ${assigned.join(", ")} is assigned, so ask for its handoff first.` : "";
    return { phases: new Set(loop.phases), line: `${spec} · ${describeLoop(loop)}${first} Next: correct the plan with crew direct, plan revise ${spec}` };
  });
}

// Work that a release made possible and that somebody has to name, and a merge that can't be credited. `isTaken`: somebody
// is on the phase, or it goes on by itself.
export function releaseFollowUps(world: ReleaseWorld, spec: string, { isTaken, direct }: { isTaken(phase: string): boolean; direct: string }): string[] {
  const state = world.states.get(spec);
  if (!state || !world.nodes) return [];
  const ready = readySet(state, world.nodes).ready.filter((phase) => !phase.code && waitsForRelease(phase.edges) && !isTaken(phase.id));
  return [...ready.map((phase) => readyLine(spec, phase, direct)), ...new Set(mergeWaits(state, world.nodes).flatMap((wait) => mergeWaitLine(spec, wait, world)))];
}

function readyLine(spec: string, phase: PhaseState, direct: string): string {
  const refusal = whyNoWorker(spec, phase, { place: "here", by: "named", direct });
  if (refusal) return `${spec} ${phase.id} is ready after its release · ${refusalText(refusal)}`;
  return `Release check: ${spec} ${phase.id} can ${phaseWork(phase) === "check" ? "be verified" : "start"} now. Next: crew launch execute ${spec} ${phase.id}`;
}

// An open PR is an ordinary wait and says nothing. Once it merged, waiting alone may never end.
function mergeWaitLine(spec: string, wait: ReturnType<typeof mergeWaits>[number], { plans, owedMerges, gap }: ReleaseWorld): string[] {
  if (gap?.spec === wait.spec && gap.phases.has(wait.id)) return [];
  const producer = plans?.joined(wait.spec)?.phases.find(({ id }) => id === wait.id);
  const pr = producer?.code ? plans?.prs(wait.spec)?.find((doc) => doc.group === prGroupOf(producer) && doc.state === "merged") : undefined;
  const owed = owedMerges?.find((merged) => merged.spec === wait.spec && merged.phases.includes(wait.id));
  if (owed) return [`${spec} · PR #${owed.number} of ${wait.spec} merged and a phase waits for it${wait.detail ?? ""}. A normal crew tick records it`];
  if (!producer || !pr) return [];
  const uncovered = uncoveredTasks(producer);
  const missing = producer.tasks.filter((task) => !task.done || uncovered.includes(task)).map((task) => task.id);
  return [`${spec} ${wait.phase} waits for the merge of ${wait.spec}#${wait.id}${wait.detail ?? ""} · PR #${pr.number} merged, but it is not proven to hold ${missing.join(", ")}. Check that work on the default branch. If it is there, clear the wait: phase set ${spec} ${wait.phase} --needs-merged none`];
}
