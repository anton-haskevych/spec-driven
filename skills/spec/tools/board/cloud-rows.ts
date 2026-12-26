import { rowKey } from "../core/row-key";
import { cloudRun } from "../crew/rules/cloud-run";
import type { PlanSource } from "../plan/read-plans";
import { APP_NAMES } from "../runtime/identity";
import { cloudKey } from "../crew/rules/crews";
import type { RuntimeId, SessionRef } from "../runtime/sessions";
import type { CloudCell, FlightRow } from "./model";


interface CloudView {
  claimsByPhase: ReadonlyMap<string, { status?: string; claim: { ref: SessionRef } }>;
  plans: Pick<PlanSource, "joined">;
  // When the newest commit of each such branch was first seen here.
  cloudProviders?: ReadonlyMap<string, RuntimeId>;
  cloudPushes?: ReadonlyMap<string, number>;
}

export function withCloud(row: FlightRow, { claimsByPhase, plans, cloudPushes, cloudProviders }: CloudView): FlightRow {
  const { spec, phase } = row, held = claimsByPhase.get(rowKey(row)), claim = held?.claim;
  const run = phase === undefined || !claim ? undefined : cloudRun({ spec, target: phase }, claim.ref.id);
  if (!run) return row;
  const local = held?.status !== "remote";
  const provider = local ? cloudProviders?.get(run.branch) : undefined;
  const pushed = local ? cloudPushes?.get(run.branch) : undefined, tasks = plans.joined(spec)?.phases.find(({ id }) => id === phase)?.tasks;
  const cloud: CloudCell = { ...(tasks && { done: tasks.filter(({ done }) => done).length, of: tasks.length }), ...(pushed !== undefined && { lastPush: new Date(pushed).toISOString() }) };
  return { ...row, cloud, app: provider ? APP_NAMES[cloudKey(provider)] : "Cloud · provider unknown" };
}
