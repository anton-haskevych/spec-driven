import { aboutOf } from "../questions/question-doc";
import type { QuestionRow } from "../questions/list";
import type { RunFile } from "./run-state";

// The phases with an unanswered question, in the run file or on the board. A question on a card is about no phase.
export function askedPhases({ unanswered }: Pick<RunFile, "unanswered">, questions: readonly QuestionRow[] = []): { spec: string; phase: string }[] {
  const onBoard = questions.flatMap((question) => {
    const about = question.answer ? undefined : aboutOf(question.about);
    return about?.spec === question.spec ? [{ spec: about.spec, phase: about.phase }] : [];
  });
  return [...unanswered.map(({ spec, phase }) => ({ spec, phase })), ...onBoard];
}
