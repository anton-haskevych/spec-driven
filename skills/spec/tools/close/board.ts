import { readCardDoc } from "../cards/card-doc";
import { refsTo } from "../cards/cover";
import { readCardIntent } from "../cards/intents";
import { cardDocPath } from "../cards/paths";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { waitingHere } from "../record/changes-here";
import { kindOf, namedSpecs } from "../record/change-kinds";
import type { UnsentChange } from "../record/unsent";
import type { RecordView } from "../record/view";

export interface PendingBoardChange {
  n: number;
  // `waits`: for something on the board, for example a release. It is saved here and leaves by itself after that, and its
  // commit is on the remote. Otherwise it leaves as soon as the remote answers.
  // `reason`: why it couldn't when somebody last tried.
  state: "unsent" | "waits";
  reason?: string;
}

export function pendingBoardChange(git: Git, spec: string, view?: RecordView): Result<PendingBoardChange | undefined> {
  const unsent = waitingHere(git);
  return unsent.ok ? pendingFor(unsent.value, spec, view) : unsent;
}

export function pendingFor(unsent: readonly UnsentChange[], spec: string, view?: RecordView): Result<PendingBoardChange | undefined> {
  let waiting: PendingBoardChange | undefined;
  for (const change of unsent) {
    const applies = affectsSpec(change, spec, view);
    if (applies === undefined) return { ok: false, reason: `can't identify the spec for board change #${change.id}` };
    if (!applies) continue;
    if (!change.held) return { ok: true, value: { n: change.id, state: "unsent", ...(change.problem !== undefined && { reason: change.problem }) } };
    // Named only when nothing else is pending: it says nothing about the plan.
    waiting ??= { n: change.id, state: "waits", ...(change.problem !== undefined && { reason: change.problem }) };
  }
  return { ok: true, value: waiting };
}

export function affectsSpec(change: UnsentChange, spec: string, view?: RecordView): boolean | undefined {
  const { args, command } = change, about = kindOf(command)?.about ?? "spec";
  switch (about) {
    case "spec": return isAbout(change, spec);
    case "session": return false;
    case "card": return cardAffectsSpec(args, spec, view);
  }
}

function isAbout(change: UnsentChange, spec: string): boolean | undefined {
  const named = namedSpecs(change);
  return !named.length || named.some((each) => !each.trim() || each.trim() !== each) ? undefined : named.includes(spec);
}

function cardAffectsSpec(args: unknown, spec: string, view?: RecordView): boolean | undefined {
  const card = readCardIntent(args);
  if (!card) return undefined;
  if (card.action === "tag-set") return false;
  if (card.action === "cover" && refsTo([...card.add, ...card.remove], spec).length > 0) return true;
  const id = card.action === "source" ? card.source.card : card.id;
  const doc = readCardDoc(view?.doc(cardDocPath(id))).doc;
  return doc?.id === id ? refsTo(doc.coveredBy, spec).length > 0 : undefined;
}
