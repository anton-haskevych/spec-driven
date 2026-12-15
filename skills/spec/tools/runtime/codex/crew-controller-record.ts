import { basename } from "node:path";
import type { WorkerHandle } from "../../crew/worker-ownership";
import { isOffered } from "../../core/people";
import { readWritablePlan } from "../../plan/state-source";
import { stampSession, type SessionFacts } from "../../sessions/stamp";
import { isPlainObject } from "../../record/document";
import { isRecent } from "../../sessions/list";
import { RECORD_LAYOUT } from "../../record/layout";
import { recordLayout, type RecordView } from "../../record/view";
import { readSessionDoc, sameHost, sessionDocPath, SESSIONS_FOLDER } from "../../sessions/session-doc";
import { sameSession } from "../identity";
import type { SourceRef } from "../sessions";
export interface Native { own: import("../sessions").SessionRef; holder: import("../../claims/remote-payload").Holder; common: string }

export function registerBoard(view: RecordView, tip: string, native: Native, stamp: { facts: SessionFacts; now: Date }) {
  if (view.tip.kind !== "at" || view.tip.sha !== tip || !availableController(view, null, native)) return;
  return stampSession(view, stamp.facts, stamp.now, { mode: "overseer" });
}

export function availableController(view: RecordView, spec: string | null, native: Native) {
  return controllerRecord(view, spec, native)?.version === null;
}

function activePlan(view: RecordView, spec: string, runner: string) {
  const plan = readWritablePlan(view, spec)?.spec;
  if (plan?.layout === RECORD_LAYOUT && plan.status === "active" && !plan.stale && !plan.dropped
    && isOffered(plan.owner, runner)) return plan;
}

export function controllerRecord(view: RecordView, spec: string | null, native: Native, main?: { path: string; branch: string; workers?: (WorkerHandle & { branch: string })[] }) {
  const required: SourceRef[] = [];
  const { own, holder } = native;
  const plan = spec === null ? undefined : activePlan(view, spec, holder.user);
  if (recordLayout(view) !== RECORD_LAYOUT || (spec !== null && !plan)) return;
  const expected = sessionDocPath(own);
  let version: string | undefined;
  const now = new Date();
  for (const path of view.paths()) {
    if (!path.startsWith(SESSIONS_FOLDER)) continue;
    const raw = view.doc(path);
    if (!isPlainObject(raw) || "version" in raw || "schemaVersion" in raw) return;
    const doc = readSessionDoc(raw).doc;
    if (!doc || sessionDocPath(doc.ref) !== path || !Number.isFinite(Date.parse(doc.lastWriteAt))
      || Date.parse(doc.lastWriteAt) > now.getTime()) return;
    if (sameHost(doc.host, holder.host)) required.push(doc.ref.source);
    if (path !== expected) {
      const worker = main?.workers?.find(w => sameSession(doc.ref, w.session));
      if (worker) {
        const target = worker.reservation.target.spec;
        const assigned = plan ?? activePlan(view, target, holder.user);
        if (!assigned || assigned.name !== target || doc.mode !== worker.reservation.target.kind || doc.spec !== target || doc.host !== holder.host || doc.who !== holder.user
          || doc.tree !== basename(worker.reservation.cwd) || doc.branch !== worker.branch
          || doc.planVersion !== assigned.planVersion || !isRecent(doc, now)) return;
        continue;
      }
      if (doc.mode === "overseer" || !doc.spec || spec === null || doc.spec === spec) return;
      continue;
    }
    if (!main || version || doc.mode !== "overseer" || (doc.spec ?? null) !== spec || doc.host !== holder.host || doc.who !== holder.user
      || doc.tree !== basename(main.path) || doc.branch !== main.branch || doc.planVersion !== plan?.planVersion
      || !sameSession(doc.ref, own) || !isRecent(doc, now)
      || (["host", "who", "tree", "branch", "spec"] as const).some(key => raw[key] !== doc[key])) return;
    version = view.version(path);
  }
  return { version: version ?? null, required };
}
