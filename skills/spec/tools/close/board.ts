import { readCardDoc } from "../cards/card-doc";
import { refsTo } from "../cards/cover";
import { CARD_COMMAND, readCardIntent } from "../cards/intents";
import { cardDocPath } from "../cards/paths";
import { gitCommonDir, type Git } from "../core/git";
import type { Result } from "../core/result";
import { isPlainObject } from "../record/document";
import { listOutbox, outboxDir, type OutboxEntry } from "../record/outbox";
import type { RecordView } from "../record/view";

export interface PendingBoardChange {
  n: number;
  state: "queued" | "waits" | "refused" | "blocked";
}

// Plan overlays omit refused changes and can show an offline tick as complete.
export function pendingBoardChange(git: Git, spec: string, view?: RecordView): Result<PendingBoardChange | undefined> {
  const common = gitCommonDir(git);
  if (!common.ok || !common.value) return { ok: false, reason: "can't locate the board outbox" };
  let waiting: PendingBoardChange | undefined;
  try {
    for (const entry of listOutbox(outboxDir(common.value))) {
      const applies = affectsSpec(entry, spec, view);
      if (applies === undefined) return { ok: false, reason: `can't identify the spec for board change #${entry.n}` };
      if (!applies) continue;
      const state = entry.blocked !== undefined ? "blocked" : entry.waits ? "waits" : entry.refused !== undefined ? "refused" : "queued";
      // Named only when nothing else is pending: it says nothing about the plan.
      if (state === "waits") {
        waiting ??= { n: entry.n, state };
        continue;
      }
      return { ok: true, value: { n: entry.n, state } };
    }
    return { ok: true, value: waiting };
  } catch {
    return { ok: false, reason: "can't read the board outbox" };
  }
}

function affectsSpec({ args, command }: OutboxEntry, spec: string, view?: RecordView): boolean | undefined {
  if (command !== CARD_COMMAND) {
    if (!isPlainObject(args) || typeof args.spec !== "string" || !args.spec.trim() || args.spec.trim() !== args.spec) return undefined;
    return args.spec === spec;
  }
  const card = readCardIntent(args);
  if (!card) return undefined;
  if (card.action === "tag-set") return false;
  if (card.action === "cover" && refsTo([...card.add, ...card.remove], spec).length > 0) return true;
  const id = card.action === "source" ? card.source.card : card.id;
  const doc = readCardDoc(view?.doc(cardDocPath(id))).doc;
  return doc?.id === id ? refsTo(doc.coveredBy, spec).length > 0 : undefined;
}
