import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { gitAt } from "../../core/git";
import { recordPortsOf } from "../../core/git-seams";
import type { Env } from "../../core/env";
import { isPlainObject } from "../../record/document";
import type { RecordOp } from "../../record/plan-writes";
import type { RecordPort } from "../../record/ref";
import { readRecordSnapshot, type RecordView } from "../../record/view";
import { writeRecord } from "../../record/write";
import { stampedBy } from "../../sessions/facts";
import { guardedSpec, guardProblem } from "../docs/release-checks";
import { pushGate } from "../push-gate";
import { questionDocPath, specDocPath, validateRecordDoc } from "../kinds";
import { docPatch, newGroupOps, phaseOps } from "../ops/change";
import { planSourceOf, readLocalPlans, type PlanReadDeps } from "../read-plans";
import { readWritablePlan, type JoinedPlan } from "../state-source";
import { prepareRevision, type Revision } from "./preview";
import { atomicPort, checkout, publish, reconcile, stage } from "./publication";

function questionOps(before: JoinedPlan, after: JoinedPlan): RecordOp[] {
  const name = before.spec.name;
  const questions = new Map(after.questions?.map(q => [q.id, q]));
  const ops: RecordOp[] = [];
  for (const old of before.questions ?? []) {
    const next = questions.get(old.id);
    const path = questionDocPath(name, old.id);
    if (!next) ops.push({ op: "delete", path });
    else if (!isDeepStrictEqual(old, next)) ops.push({ op: "update", path, patch: docPatch(old, next) });
    questions.delete(old.id);
  }
  for (const doc of questions.values()) ops.push({ op: "create", path: questionDocPath(name, doc.id), doc });
  return ops;
}

function changes(view: RecordView, revision: Revision, key: string) {
  const ops: RecordOp[] = [];
  for (const { plan, source } of revision.inputs) {
    if (source !== "board") continue;
    const name = plan.spec.name;
    const next = revision.after.get(name)!;
    if (isDeepStrictEqual(plan, next)) throw Error("No change to " + name);
    const spec = guardedSpec({ ...next.spec, planVersion: plan.spec.planVersion + 1, lastRevision: key }, next.phases, plan.phases);
    const unguarded = guardProblem(plan.spec, spec);
    if (unguarded) throw Error(unguarded);
    ops.push({ op: "update", path: specDocPath(name), patch: docPatch(plan.spec, spec) },
      ...phaseOps(name, plan.phases, next.phases), ...newGroupOps(view, plan, next.phases), ...questionOps(plan, next));
  }
  return ops;
}

function confirmed(port: RecordPort, names: string[], key: string) {
  const tip = port.fetchTip();
  if (tip.kind !== "at") return;
  const view = readRecordSnapshot(port, tip.sha);
  if (!view.ok) return;
  return names.every(name => readWritablePlan(view.value, name)?.spec.lastRevision === key) ? tip.sha : undefined;
}

export async function saveRevision(root: string, spec: string, input: unknown, deps: PlanReadDeps & { env?: Env }, also: string[]) {
  if (!isPlainObject(input)) throw Error("Apply requires the resolved preview");
  // Live capacity is advice. Neither replay identity nor the checked change depends on it.
  const { readiness: _advice, ...preview } = input;
  if (preview.spec !== spec || !isPlainObject(preview.draft)) throw Error("Apply requires the resolved preview");
  const git = gitAt(root, deps.runner);
  const port = recordPortsOf(git, deps)?.port;
  const key = createHash("sha256").update(JSON.stringify(preview)).digest("hex");
  const scope = [spec, ...also];
  if (!Array.isArray(preview.sources) || !isDeepStrictEqual(preview.sources.map(s => s?.name), scope)) throw Error("Scope changed");
  const names = preview.sources.filter(s => s.source === "board").map(s => String(s.name));
  const saved = port && names.length && confirmed(port, names, key);
  if (preview.publication && (saved || !names.length)) {
    const base = checkout(git);
    if (!isPlainObject(preview.publication) || typeof preview.publication.head !== "string" ||
      preview.publication.branch !== base.branch || preview.publication.remote !== base.remote) throw Error("Checkout changed");
    const status = reconcile(git, { ...base, head: preview.publication.head }, key, preview.outputs);
    if (status) return status;
    if (saved) return "plan: document publication unconfirmed";
  }
  if (saved) return "plan: revision confirmed at " + saved;
  const initial = prepareRevision(root, spec, preview.draft, deps, also);
  verify(initial, preview);
  const base = initial.preview.publication;
  const docs = base && stage(git, base, initial.files, key, pushGate(root, deps));
  if (!names.length && docs) {
    verify(prepareRevision(root, spec, preview.draft, deps, also), preview);
    publish(git, docs);
    return reconcile(git, docs, key, preview.outputs, docs.commit) ?? "plan: file publication unconfirmed";
  }
  if (!port) throw Error("Missing board origin");
  const stamp = stampedBy(git, deps.env, root, new Date());
  const result = await writeRecord(docs ? atomicPort(port, git, docs) : port, stamp(view => {
    try {
      if (readLocalPlans(root, deps, new Date()).pending) throw Error("Pending local writes");
      const plans = planSourceOf({ kind: "read", view, live: true });
      const revision = prepareRevision(root, spec, preview.draft, deps, also, plans);
      verify(revision, preview);
      return { ops: changes(view, revision, key), message: "record: revise " + names.join(", ") };
    } catch (error) { return { refused: "Inputs changed or invalid revision, read again: " + String(error) }; }
  }), { validate: validateRecordDoc, maxOps: 500, planRevision: true, snapshot: true });
  const tip = confirmed(port, names, key);
  if (tip && docs) return reconcile(git, docs, key, preview.outputs) ?? "plan: file publication unconfirmed";
  if (tip) return "plan: revision confirmed at " + tip;
  if (result.kind === "refused" || result.kind === "invalid") return "plan: " + (result.kind === "refused" ? result.reason : result.problems.join(", "));
  if (result.kind === "failed") return "plan: " + result.reason + ". Keep this preview for reconciliation.";
  return "plan: publication unconfirmed. Keep this preview for reconciliation.";
}

function verify(revision: Revision, preview: unknown) {
  if (!isDeepStrictEqual(JSON.parse(JSON.stringify(revision.preview)), preview)) throw Error("Preview inputs changed");
  if (revision.preview.pending) throw Error("Pending local writes");
  if (revision.preview.warnings.length) throw Error(revision.preview.warnings.join(", "));
}
