import { read, type Hub } from "../hub/open";
import { watchMain, type HeardMain } from "../mainline/main-moved";
import { validateRecordDoc } from "../plan/kinds";
import { livePlan, type Publication, type ReleaseProof } from "../plan/ops/live";
import { PLAN_OPS } from "../plan/pr-sync-send";
import { nothingLeft, unwritten, withoutRefused, type Unwritten } from "../plan/write-specs";
import type { RecordPort } from "../record/ref";
import type { RecordView } from "../record/view";
import { writeRecord } from "../record/write";
import { guardedWrite } from "../runtime/write-guard";
import { blockedSpecs } from "./blocked-specs";

export function publishable(hub: Hub, project: string, allowed: string[], files?: Publication["files"]): Publication | undefined {
  const blocked = read(hub, (db) => blockedSpecs(db, project));
  return blocked.ok ? { allowed, blocked: blocked.value, files } : undefined;
}

// The main whose settings and documents a release was judged by.
export interface JudgedMain {
  tip: string;
  heard: HeardMain;
  // Asks origin.
  isPublished(): boolean;
}

export async function publishLive(port: RecordPort, observed: RecordView, proofs: ReadonlyMap<string, ReleaseProof>, day: string,
  current: () => Publication | undefined, only?: string, main?: JudgedMain): Promise<Unwritten> {
  const left = nothingLeft(), written = new Set<string>();
  const plan = withoutRefused(livePlan(observed, proofs, day, current, only), left, written);
  const check = plan(observed);
  if ("refused" in check) return { why: check.refused, ...left };
  if ("unchanged" in check) return left;
  const result = await guardedWrite(() => {
    // Origin is asked once. What it gets after that counts when this computer heard of it before the write is through.
    const movedFrom = main && watchMain(main.heard), isCurrent = !main || main.isPublished();
    return writeRecord(port, (view) => !isCurrent || (main && movedFrom?.(main.tip)) ? { refused: "published policy changed", waits: true } : plan(view), { snapshot: true, validate: validateRecordDoc, maxOps: PLAN_OPS });
  });
  return result.ok ? unwritten(result.value, written, left) : { why: result.reason, ...left };
}
