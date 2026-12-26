import { SPEC_NAME } from "../core/spec-folders";
import type { NewEvent } from "../hub/event-kinds";
import type { DocumentChange } from "../record/confirmed";
import { parseDoc } from "../record/document";
import type { RecordCommit } from "../record/event-rules";
import type { UnsentChange } from "../record/unsent";
import { CARD_COMMAND, canRemoveCoverage, readCardIntent } from "./intents";
import { cardDocPath, sourceDocPath, SOURCES_FOLDER } from "./paths";
import { readSourceDoc } from "./source-doc";
import { SPEC_APP } from "./spec-card";

// A later edit can change the links. The immutable origin and the marked commit still agree.
export function replacementEvents(project: string, commits: readonly RecordCommit[], documents: readonly DocumentChange[], pending: readonly UnsentChange[]): NewEvent[] {
  const waiting = new Map(pending.map(change => [change.marker, change]));
  const sources = new Map(documents.filter(doc => doc.path.startsWith(SOURCES_FOLDER)).map(doc => [doc.path, doc.text]));
  return commits.flatMap(({ marker, paths }) => {
    const saved = marker && waiting.get(marker);
    if (!saved || saved.command !== CARD_COMMAND) return [];
    const intent = readCardIntent(saved.args);
    if (!intent || !canRemoveCoverage(intent)) return [];
    const verb = intent.action === "cover" ? "unlinked" : intent.status === "done" ? "closed" : "dropped";
    return paths.flatMap((path): NewEvent[] => {
      const text = sources.get(path);
      const origin = text && readSourceDoc(parseDoc(text)).doc;
      if (!origin || origin.role !== "origin" || origin.app !== SPEC_APP || !origin.ref.startsWith(SPEC_APP + ":")) return [];
      const spec = origin.ref.slice(SPEC_APP.length + 1);
      if (!SPEC_NAME.test(spec) || path !== sourceDocPath(origin.card, "a") || !paths.includes(cardDocPath(origin.card))) return [];
      return [{ project, kind: "card-replaced", spec, text: `${intent.id} ${verb}. Work on ${spec} continues on ${origin.card}.` }];
    });
  });
}
