import { read, type Hub } from "../hub/open";
import { validateRecordDoc } from "../plan/kinds";
import { livePlan, type Publication, type ReleaseProof } from "../plan/ops/live";
import { failureOf, PLAN_OPS } from "../plan/pr-sync-send";
import type { RecordPort } from "../record/ref";
import type { RecordView } from "../record/view";
import { writeRecord } from "../record/write";
import { guardedWrite } from "../runtime/write-guard";
import { blockedSpecs } from "./blocked-specs";

export function publishable(hub: Hub, project: string, allowed: string[], files?: Publication["files"]): Publication | undefined {
  const blocked = read(hub, (db) => blockedSpecs(db, project));
  return blocked.ok ? { allowed, blocked: blocked.value, files } : undefined;
}

export async function publishLive(port: RecordPort, observed: RecordView, proofs: ReadonlyMap<string, ReleaseProof>, day: string,
  current: () => Publication | undefined, only?: string, published?: () => boolean): Promise<string | undefined> {
  const plan = livePlan(observed, proofs, day, current, only);
  const check = plan(observed);
  if ("refused" in check) return check.refused;
  if ("unchanged" in check) return;
  const result = await guardedWrite(() => writeRecord(port, view => published && !published() ? { refused: "published policy changed" } : plan(view), { snapshot: true, validate: validateRecordDoc, maxOps: PLAN_OPS }));
  return result.ok ? failureOf(result.value) : result.reason;
}
