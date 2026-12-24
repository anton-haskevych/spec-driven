import { rowKey } from "../core/row-key";
import { cloudRun } from "../crew/rules/cloud-run";
import type { PlanSource } from "../plan/read-plans";
import type { SessionRef } from "../runtime/sessions";
import type { CloudCell, FlightRow } from "./model";

// Phases that are built in Claude's cloud, on the board of every computer. Only the one that started them knows their pushes.

interface CloudView {
  claimsByPhase: ReadonlyMap<string, { claim: { ref: SessionRef } }>;
  plans: Pick<PlanSource, "joined">;
  // When the newest commit of each such branch was first seen here.
  cloudPushes?: ReadonlyMap<string, number>;
}

export function withCloud(row: FlightRow, { claimsByPhase, plans, cloudPushes }: CloudView): FlightRow {
  const { spec, phase } = row, claim = claimsByPhase.get(rowKey(row))?.claim;
  const run = phase === undefined || !claim ? undefined : cloudRun({ spec, target: phase }, claim.ref.id);
  if (!run) return row;
  const pushed = cloudPushes?.get(run.branch), tasks = plans.joined(spec)?.phases.find(({ id }) => id === phase)?.tasks;
  const cloud: CloudCell = { ...(tasks && { done: tasks.filter(({ done }) => done).length, of: tasks.length }), ...(pushed !== undefined && { lastPush: new Date(pushed).toISOString() }) };
  return { ...row, cloud };
}
