import { isDeepStrictEqual } from "node:util";
import { ideaQuestion, type IdeaText } from "../backlog/idea-intent";
import { fullCommit } from "../core/commit";
import { isOffered } from "../core/people";
import { SPEC_NAME } from "../launch/title";
import { readWritablePlan } from "../plan/state-source";
import { RECORD_LAYOUT } from "../record/layout";
import { recordLayout, type RecordView } from "../record/view";
import type { RecordPlan } from "../record/write";
import { readSessionDoc, sameActor, sessionDocPath, type SessionActor } from "../sessions/session-doc";
import type { SessionFacts } from "../sessions/stamp";
import { cardProblems } from "./check";
import { contactDetailsIn } from "./contact";
import { addCardEdit, type See } from "./plans";
import { originOf, readCards } from "./read";

export type IdeaCard = IdeaText & {
  action: "card-idea"; expectedTip: string; turn: string; at: string; generation: string;
};

export function validIdeaCard(request: IdeaCard) {
  const { title, quote, action, expectedTip, turn, at, generation } = request;
  return action === "card-idea" && [title, quote, turn, at, expectedTip, generation].every(s =>
    typeof s === "string" && s.trim() && s.isWellFormed() && !s.includes("\0") && Buffer.byteLength(s) <= 8192)
    && fullCommit(expectedTip) && !ideaQuestion(request) && !contactDetailsIn(title).length && !contactDetailsIn(quote).length
    && isDeepStrictEqual(request, { title, quote, action, expectedTip, turn, at, generation });
}

export function registeredIdeaWriter(view: RecordView, facts: SessionFacts) {
  const stamp = readSessionDoc(view.doc(sessionDocPath(facts.ref))).doc;
  if (!stamp?.spec || !SPEC_NAME.test(stamp.spec) || !sameActor(stamp, facts) || stamp.who !== facts.who
    || stamp.mode !== "execute" || !facts.branch || stamp.branch !== facts.branch || stamp.tree !== facts.tree) return false;
  const plan = readWritablePlan(view, stamp.spec);
  return plan?.spec.layout === RECORD_LAYOUT && isOffered(plan.spec.owner, facts.who) && stamp.planVersion === plan.spec.planVersion;
}

export function ideaCardEdit(view: RecordView, request: IdeaCard, actor: SessionActor) {
  const { title, quote, at, turn } = request;
  if (view.tip.kind !== "at" || view.tip.sha !== request.expectedTip || recordLayout(view) !== RECORD_LAYOUT
    || !validIdeaCard(request) || cardProblems(view).length) return { refused: "Check the current board and idea source." };
  const existing = readCards(view).map(card => ({ title: card.title, quote: originOf(view, card.id)!.quote }));
  const question = ideaQuestion(request, existing);
  if (question) return { refused: question };
  const origin = { app: actor.ref.source.runtime, occurredAt: at, quote, ref: "session " + actor.ref.id + " turn " + turn, actor };
  return addCardEdit(view, { title, commitment: "idea", tags: [], at, origin });
}

export function ideaCardPlan(request: IdeaCard, facts: SessionFacts, see: See): RecordPlan {
  return view => {
    if (!registeredIdeaWriter(view, facts)) return { refused: "Check the active execution registration." };
    const edit = ideaCardEdit(view, request, { ref: facts.ref, host: facts.host });
    if (!("ops" in edit)) return { refused: "refused" in edit ? edit.refused : edit.unchanged };
    see(edit.line);
    return { ops: edit.ops, message: edit.message };
  };
}
