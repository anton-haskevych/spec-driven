import { questionDocPath, questionsFolder } from "../plan/kinds";
import { pathsIn, type RecordView } from "../record/view";
import { questionNumber, readQuestionDoc, type QuestionDoc } from "./question-doc";

// A spec's questions in the order they were asked; one that doesn't read is left out.
export function readSpecQuestions(view: RecordView, spec: string): QuestionDoc[] {
  const docs = pathsIn(view, questionsFolder(spec)).flatMap((path) => {
    const doc = readQuestionDoc(view.doc(path)).doc;
    return doc && questionDocPath(spec, doc.id) === path ? [doc] : [];
  });
  return docs.toSorted((a, b) => questionNumber(a.id) - questionNumber(b.id));
}
