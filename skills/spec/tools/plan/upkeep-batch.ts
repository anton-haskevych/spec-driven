import type { ArchiveCandidate } from "./upkeep-archives";
import { backlogEntries } from "../backlog/items";
import { backlogIndex } from "../cards/backlog-origin";
import { backlogCardIntent, withImportEvidence } from "../cards/backlog-card";
import { addCardEdit } from "../cards/plans";
import { missingSpecCards } from "../cards/spec-card";
import { IMPORT_SUBJECT, UPKEEP_SUBJECT } from "../record/event-rules";
import { planWrites, type RecordOp } from "../record/plan-writes";
import { viewWith, type RecordView } from "../record/view";
import { recordSpecNames, validateRecordDoc } from "./kinds";
import { JOIN_MAX_OPS, newSpecPlan } from "./new-spec";
import { publishedCard } from "./published-coverage";
import type { upkeepChoices } from "./upkeep-choices";

type Item = { ops: RecordOp[] } | { refused: string };
type Choices = ReturnType<typeof upkeepChoices>;

export function upkeepBatch(view: RecordView, { joins, docs, at, stayed }: Choices, limit = JOIN_MAX_OPS) {
  const ops: RecordOp[] = [], joined: string[] = [];
  const reasons = new Map(stayed.map(item => [item.spec, item.reason]));
  function include(spec: string, edit: Item) {
    const result = checkedItem(view, edit, ops.length, limit);
    if (result.reason !== undefined) {
      const prior = reasons.get(spec);
      reasons.set(spec, prior && prior !== result.reason ? prior + ". " + result.reason : result.reason);
      return false;
    }
    view = viewWith(view, result.changes);
    ops.push(...result.ops);
    return true;
  }

  const remaining = new Map(docs.specs().map(folder => [folder.name, {}]));
  for (const name of recordSpecNames(view.paths())) remaining.set(name, {});
  for (const plan of joins) {
    const spec = plan.spec.name;
    const edit = newSpecPlan(plan, "upkeep")(view);
    if ("unchanged" in edit) continue;
    if (include(spec, edit)) joined.push(spec);
    // A deferred join carries its own card. A plan that cannot fit even by itself stays in files.
    if ("refused" in edit || edit.ops.length <= limit) remaining.delete(spec);
  }
  for (const spec of missingSpecCards(view, remaining)) {
    const card = publishedCard(view, docs, spec, at);
    if (card) include(spec, card);
  }
  const imports: { id: string; version: string; name: string }[] = [];
  const entries = backlogEntries(docs);
  const prior: ArchiveCandidate[] = [];
  const index = entries.length ? backlogIndex(view) : undefined;
  for (const entry of entries) {
    const { name, item } = entry;
    const origin = item && index?.origins.get(item.file);
    if (!item || item.importProblem) reasons.set(name, item?.importProblem ?? "unreadable backlog file");
    else if (index?.uncertain.has(item.file)) reasons.set(name, "uncertain backlog origin");
    else if (origin) prior.push({ ...entry, item, origin });
    else {
      const edit = addCardEdit(view, backlogCardIntent(item, item.file, at, []));
      if (!edit.id) reasons.set(name, "invalid work tags");
      else if (include(name, edit)) imports.push({ id: edit.id, version: item.version, name });
    }
  }
  const subject = joined.length ? UPKEEP_SUBJECT : imports.length ? IMPORT_SUBJECT : "record: restore missing spec cards";
  const message = withImportEvidence(subject, imports);
  return { ops, joined, imports, prior, stayed: [...reasons].map(([spec, reason]) => ({ spec, reason })), message };
}

function checkedItem(view: RecordView, edit: Item, used: number, limit: number) {
  if ("refused" in edit) return { reason: edit.refused };
  if (edit.ops.length > limit) return { reason: "item exceeds the operation limit" };
  if (used + edit.ops.length > limit) return { reason: "next batch" };
  const checked = planWrites(view, edit.ops, validateRecordDoc, [], limit);
  if (checked.kind !== "planned")
    return { reason: checked.kind === "invalid" ? "invalid board documents" : "conflicting board documents" };
  return { changes: checked.changes, ops: edit.ops };
}
