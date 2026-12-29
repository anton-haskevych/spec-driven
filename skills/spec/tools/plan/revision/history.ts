import { parseJson } from "../../core/json";
import type { ReadSpecFile } from "../../core/spec-docs";
import { isPlainObject, serializeDoc } from "../../record/document";
import { readPhaseDoc, type PhaseDoc } from "../docs/phase-doc";
import type { JoinedPlan } from "../state-source";
import { preferredGroups } from "../docs/preferred-groups";
import { newTasks } from "../docs/new-tasks";

export const HISTORY = "revision.json";

export function fileHistory(read: ReadSpecFile) {
  const text = read(HISTORY);
  return historyFrom(text);
}

export function historyFrom(text: string | undefined) {
  if (!text) return;
  const doc = parseJson(text);
  if (!isPlainObject(doc) || !Array.isArray(doc.phases) || !Number.isSafeInteger(doc.version)) return;
  const phases = doc.phases.flatMap(p => readPhaseDoc(p).doc ?? []);
  const problems: string[] = [];
  const order = preferredGroups(doc.preferredOrder, phases.map(p => p.id), problems);
  if (problems.length || Number(doc.version) < 1 || new Set(phases.map(p => p.id)).size !== doc.phases.length) return;
  return { phases, order, version: Number(doc.version) };
}

export function historyText(plan: JoinedPlan) {
  return serializeDoc({ version: plan.spec.planVersion + 1, preferredOrder: plan.spec.preferredOrder,
    phases: plan.phases.map(p => p.retired ? p : {
      id: p.id, title: p.title, file: p.file, outcome: "", needs: p.needs, needsMerged: p.needsMerged, needsDeployed: p.needsDeployed,
      work: p.work, why: p.why, gate: p.gate, code: p.code, transferred: p.transferred,
      tasks: p.tasks.map(t => ({ id: t.id, origin: t.origin, gate: t.gate, text: t.text, done: false })),
    }) });
}

export function restoreIds(doc: PhaseDoc, history: PhaseDoc[] = []) {
  const old = history.find(p => p.id === doc.id);
  if (!old) return doc;
  if (old.retired) throw Error("Cannot reuse a retired phase " + doc.id);
  const fresh = newTasks(history, doc.id, doc.tasks.map(t => t.text));
  const tasks = doc.tasks.map((t, i) => {
    const prior = old.tasks[i];
    if (prior?.text === t.text) return { ...t, id: prior.id, ...(prior.origin && { origin: prior.origin }) };
    const candidates = history.flatMap(p => p.tasks.filter(before => before.text === t.text));
    if (candidates.length > 1) throw Error("Ambiguous task in file phase " + doc.id);
    const match = candidates[0];
    if (match) return { ...t, id: match.id, ...(match.origin && { origin: match.origin }) };
    return { ...t, id: fresh[i]!.id };
  });
  return { ...doc, tasks, ...(old.transferred && { transferred: old.transferred }) };
}
