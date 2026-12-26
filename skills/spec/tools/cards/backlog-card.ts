import { isAbsolute, relative } from "node:path";
import type { BacklogItem } from "../backlog/items";
import { withoutUndefined } from "../core/read-fields";
import { IMPORT_TRAILER } from "../record/event-rules";
import type { ImportEvidence } from "../record/import-history";
import type { RecordView } from "../record/view";
import type { RecordPlan } from "../record/write";
import { addCardEdit, cardPlan, type AddCardIntent, type See } from "./plans";
import type { SourceDoc } from "./source-doc";
import { isPlainObject } from "../record/document";
import { cardDocPath, sourceDocPath, SOURCES_FOLDER } from "./paths";
import { readSourceDoc } from "./source-doc";
import { readCards } from "./read";

export const BACKLOG_APP = "backlog";

function cardText(text: string) {
  return text.replace(/\d{10,}/g, "[number]");
}

export function backlogCardIntent(item: BacklogItem, ref: string, at: string, coveredBy: readonly string[]): AddCardIntent {
  return withoutUndefined({
    title: cardText(item.title),
    commitment: "asked" as const,
    priority: item.priority,
    due: item.due,
    tags: item.tags,
    coveredBy: coveredBy.length > 0 ? [...coveredBy] : undefined,
    at,
    origin: { app: BACKLOG_APP, occurredAt: item.created ?? at, quote: cardText(item.body || item.title), ref },
  });
}

// Planned at the tip: of two sessions importing the same file, the second finds the first's card.
export function importCardPlan(intent: AddCardIntent, see?: See, version?: string): RecordPlan {
  return cardPlan((view) => {
    const { origins, uncertain } = backlogIndex(view);
    const ref = intent.origin.ref;
    if (uncertain.has(ref)) return { refused: ref + " has an uncertain backlog origin" };
    const card = origins.get(ref)?.card;
    if (card) return { refused: ref + " is already card " + card };
    const edit = addCardEdit(view, intent);
    if (!edit.id || !version) return edit;
    return { ...edit, message: withImportEvidence(edit.message, [{ id: edit.id, version }]) };
  }, see);
}

export function withImportEvidence(subject: string, imports: readonly { id: string; version: string }[]) {
  const lines = imports.map(({ id, version }) => IMPORT_TRAILER + ": " + id + " " + version);
  return lines.length ? subject + "\n\n" + lines.join("\n") : subject;
}

export function backlogIndex(view: RecordView, cards = readCards(view)) {
  const ids = new Set(cards.map(card => card.id));
  const origins = new Map<string, SourceDoc>();
  const uncertain = new Set<string>();
  const seen = new Set<string>(), multiple = new Set<string>();
  for (const path of view.paths()) {
    if (!path.startsWith(SOURCES_FOLDER)) continue;
    const raw = view.doc(path);
    if (!isPlainObject(raw) || raw.role !== "origin") continue;
    const id = path.split("/")[1]!;
    if (seen.has(id)) multiple.add(id);
    seen.add(id);
    if (raw.app !== BACKLOG_APP || typeof raw.ref !== "string") continue;
    const source = readSourceDoc(raw).doc;
    if (!source || !ids.has(id) || source.card !== id || path !== sourceDocPath(id, "a") ||
        !view.version(cardDocPath(id)) || origins.has(raw.ref)) uncertain.add(raw.ref);
    if (source) origins.set(source.ref, source);
  }
  for (const [ref, source] of origins) if (multiple.has(source.card)) uncertain.add(ref);
  return { origins, uncertain };
}

export function importProblem(item: BacklogItem, source: SourceDoc, evidence?: ImportEvidence) {
  const doubtful = "cannot prove original import " + source.card;
  const changed = "source changed since " + source.card;
  if (!evidence || item.importProblem) return doubtful;
  if ("version" in evidence) return evidence.version === item.version ? undefined : changed;
  const card = evidence.legacy;
  if (card.status !== "open" || card.commitment === "promised" || /\[number\]/.test(card.title + source.quote)) return doubtful;
  if (card.title !== item.title || card.priority !== item.priority || card.due !== item.due ||
      JSON.stringify(card.tags) !== JSON.stringify(item.tags) || source.quote !== (item.body || item.title) ||
      source.occurredAt !== (item.created ?? card.createdAt)) return changed;
}

export function backlogRef(item: BacklogItem, projectDir: string) {
  return isAbsolute(item.file) ? relative(projectDir, item.file) : item.file;
}

export function remainingFiles(items: readonly BacklogItem[], index: ReturnType<typeof backlogIndex>, projectDir: string,
  warnings: string[] = [], evidence: ReadonlyMap<string, ImportEvidence> = new Map()): BacklogItem[] {
  return items.filter(item => {
    const ref = backlogRef(item, projectDir);
    const origin = index.origins.get(ref);
    if (!origin && !index.uncertain.has(ref)) return true;
    const problem = !origin || index.uncertain.has(ref) ? "uncertain backlog origin" : importProblem(item, origin, evidence.get(origin.card));
    if (!problem) return false;
    const reason = origin && (problem.startsWith("source changed") || origin.quote !== cardText(item.body || item.title))
      ? "differs from " + origin.card : problem;
    warnings.push(ref + " " + reason + ". The file is still open.");
    return true;
  });
}
