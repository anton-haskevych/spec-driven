import { isDeepStrictEqual } from "node:util";
import type { ConfirmedAnswer } from "../../commands/managed-questions";
import { questionNumber, type QuestionDoc } from "../../questions/question-doc";

export type IdSelector = { id: string; ifVersion?: string };
type Selection = { action: string; spec: string; question?: string; recommend?: string } & (IdSelector | { phase: string });

export function questionId(value: string) {
  const n = questionNumber(value);
  return n > 0 && Number.isSafeInteger(n) && value === "q" + n;
}

export function questionRequestText(input: Selection) {
  const head = [input.action, input.spec];
  if ("id" in input) return [...head, input.id, ...(input.ifVersion ? ["--if-version", input.ifVersion] : [])].join(" ");
  const args = [...head, input.phase];
  if (input.question) args.push(input.question);
  if (input.recommend) args.push("--recommend", input.recommend);
  return args.join(" ");
}

export function decisionRequest(target: ConfirmedAnswer["target"], selector?: IdSelector,
  opening?: "ask" | "park", doc?: QuestionDoc) {
  const { action, spec, phase, id, questionVersion } = target;
  if (opening !== undefined) {
    if (selector || !doc || opening !== (action === "answer" ? "ask" : "park")) return;
    return questionRequestText({ action: opening, spec, phase, question: doc.question, recommend: doc.recommend });
  }
  if (selector === undefined) return questionRequestText({ action, spec, phase });
  if (!questionId(id) || !isDeepStrictEqual(selector, { id, ...(selector?.ifVersion !== undefined && { ifVersion: questionVersion }) })) return;
  return questionRequestText({ action, spec, ...selector });
}
