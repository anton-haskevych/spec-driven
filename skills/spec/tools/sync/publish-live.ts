import { claimsOf } from "../claims/claim-store";
import { isPlainObject } from "../record/document";
import { unsentChanges } from "../record/unsent";
import type { Hub } from "../hub/open";
import { validateRecordDoc } from "../plan/kinds";
import { livePlan, type Publication, type ReleaseProof } from "../plan/ops/live";
import { failureOf, PLAN_OPS } from "../plan/pr-sync-send";
import type { RecordPort } from "../record/ref";
import type { RecordView } from "../record/view";
import { writeRecord } from "../record/write";
import { guardedWrite } from "../runtime/write-guard";

export function publishable(hub: Hub, project: string, allowed: string[], files?: Publication["files"]): Publication | undefined {
  const pending = unsentChanges(hub, project), claims = claimsOf(hub, project);
  if (!pending.ok || !claims.ok) return;
  const blocked = new Set(claims.value.map(row => row.spec));
  for (const { args } of pending.value) {
    if (isPlainObject(args) && typeof args.spec === "string") blocked.add(args.spec);
  }
  return { allowed, blocked, files };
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
