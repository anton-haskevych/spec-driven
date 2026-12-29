import { fullCommit } from "../../core/commit";
import type { RecordHistory } from "../../record/confirmed";
import { isPlainObject, parseDoc } from "../../record/document";
import type { RecordPort } from "../../record/ref";
import { openRecordView, type RecordView } from "../../record/view";
import { phaseDocPath, specDocPath, questionsFolder } from "../kinds";
import { readWritablePlan } from "../state-source";
import { readPhaseDoc } from "../docs/phase-doc";
import { aboutOf } from "../../questions/question-doc";
import { readSpecQuestions } from "../../questions/read";
import { stable } from "./authority";

export interface Receipt { tip: string; documents?: string }

export function acceptance(port: RecordPort, history: RecordHistory, names: string[], key: string, preview: Record<string, unknown>) {
  const { base, affected } = preview;
  const unknown = () => { throw Error("Revision history unconfirmed. Preserve the original preview"); };
  return (view: RecordView): Receipt | undefined => {
    if (view.tip.kind !== "at") return unknown();
    const tip = view.tip.sha;
    if (preview.dependencies === undefined) {
      if (names.every(name => readWritablePlan(view, name)?.spec.lastRevision === key)) return { tip };
      return unknown();
    }
    if (typeof base !== "string" || !fullCommit(base) || !Array.isArray(affected)) return unknown();
    if (tip === base) return;
    const found = names.map(name => {
      const versions = history.versions(specDocPath(name), base, tip);
      if (!versions.ok || versions.value === "replaced" || !versions.value.length) return unknown();
      for (const { text, commit } of versions.value) {
        const doc = text && parseDoc(text);
        if (!isPlainObject(doc) || !commit || !fullCommit(commit)) return unknown();
        const receipt = doc.lastRevision;
        if (typeof receipt !== "string") continue;
        const [identity, documents] = receipt.split(":");
        if (identity === key) return { tip: commit, documents };
      }
    });
    if (!found.some(Boolean)) return;
    const saved = found[0];
    if (!saved || !found.every(row => row?.tip === saved.tip && row.documents === saved.documents)) return unknown();
    const accepted = openRecordView(port, { kind: "at", sha: saved.tip });
    if (!accepted.ok) return unknown();
    for (const name of names) {
      const rows = affected.filter(row => row.spec === name);
      const spec = accepted.value.doc(specDocPath(name));
      if (!isPlainObject(spec) || spec.lastRevision !== (saved.documents ? key + ":" + saved.documents : key)) return unknown();
      for (const row of rows) {
        const phase = readPhaseDoc(accepted.value.doc(phaseDocPath(name, row.phase))).doc;
        if (stable(phase) !== stable(row.after)) return unknown();
      }
      const all = readSpecQuestions(accepted.value, name);
      if (all.length !== accepted.value.paths().filter(path => path.startsWith(questionsFolder(name))).length) return unknown();
      const questions = all.filter(q => rows.some(row => row.phase === aboutOf(q.about)?.phase));
      const source = Array.isArray(preview.sources) && preview.sources.find(s => s.name === name);
      if (!source || stable(questions) !== stable(source.questions)) return unknown();
      if (source.order && stable(spec.preferredOrder ?? null) !== stable(source.order[1])) return unknown();
    }
    return saved;
  };
}
