import { waitsOf } from "../core/phase-needs";
import { rowKey } from "../core/row-key";
import { waitDetail } from "../core/wait-reasons";
import { builds } from "../core/work-kind";
import { hasFinishedStatus, isFinished } from "../graph/nodes";
import { openFollowUp } from "../plan/remaining";
import { completePlan } from "../plan/state-source";
import { claimsOnBoard, isOnBoard } from "./flight";
import type { ReadyRow } from "./model";
import type { BoardView } from "./observed";
import { resolvedPhaseKeys } from "./phase-keys";

export function remainingFollowUps(inputs: BoardView) {
  const claims = "snapshot" in inputs ? inputs.claimsByPhase : claimsOnBoard(inputs);
  return [...inputs.nodes.values()].flatMap(node => {
    if (!isFinished(node) || node.status === "paused" || node.meta.stale) return [];
    const spec = node.spec.name;
    const state = inputs.states.get(spec);
    if (!state) return [];
    const plan = inputs.plans.joined(spec);
    if (plan && !completePlan(plan, spec)) return [];
    const ids = hasFinishedStatus(node)
      ? node.status === "done" && plan?.spec.status === "done" ? plan.spec.followUps : undefined
      : state.phases.map(p => p.id);
    const available = state.phases.filter(p => openFollowUp(p, ids) && !claims.has(rowKey({ spec, phase: p.id })));
    return available.length ? [{ node, state, allowed: new Set(available) }] : [];
  });
}

export function displayLanes(rows: ReadyRow[], inputs: BoardView) {
  const ready: ReadyRow[] = [], noCode: ReadyRow[] = [];
  for (const row of rows) {
    if (!row.work || row.work === "code" || row.work === "design") ready.push(row);
    else noCode.push(row);
  }
  if (!noCode.length) return { ready, noCode };
  const targets = new Map(noCode.map(row => [rowKey(row), new Set<string>()]));
  for (const [spec, state] of inputs.states) {
    if (!isOnBoard(inputs.nodes.get(spec))) continue;
    for (const phase of state.phases) {
      if (phase.done || !builds(phase)) continue;
      for (const ref of waitsOf(state, phase)) {
        for (const target of resolvedPhaseKeys([ref], state, inputs.nodes)) {
          targets.get(target.key)?.add(`${spec} #${phase.id}${waitDetail(phase, ref)}`);
        }
      }
    }
  }
  return { ready, noCode: noCode.map(row => {
    const blocks = targets.get(rowKey(row));
    return blocks?.size ? { ...row, blocks: [...blocks] } : row;
  }) };
}
