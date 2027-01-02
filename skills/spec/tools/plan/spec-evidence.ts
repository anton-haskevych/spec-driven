import type { Git } from "../core/git";
import { questionKey } from "./git-answer-rules";
import { answerBook } from "./git-answers";
import type { AnswerStore } from "./git-answer-store";
import type { Kept, MergeEvidence } from "./delivery-history";
import { ancestryFrom, broughtOnce, evidenceFrom, keptAncestry, keptEvidence } from "./merge-evidence";
import type { IsAncestor } from "./pr-sync";
import type { JudgedBy } from "./seen-prs";
import type { Doubt, GitAnswers, GitStop, Hears } from "./stored-answers";

export interface KeptBy extends JudgedBy {
  isAncestor: Kept<IsAncestor>;
  evidence: Kept<MergeEvidence>;
}

// What one job knows from Git about many specs, and whose question stayed open.
export interface SpecEvidence {
  asking(spec: string): JudgedBy;
  kept(spec: string, hears?: Hears): KeptBy;
  answers(spec: string): GitAnswers;
  // Only specs about which something is unknown or unsure. "not asked": it came up where only kept answers count.
  doubts: ReadonlyMap<string, ReadonlySet<Doubt>>;
  // Specs for which Git gave no answer, and the first reason.
  stops: ReadonlyMap<string, GitStop>;
  // Specs with a question that had to wait for another time.
  withheld: ReadonlySet<string>;
  // What this clone could not say about commits, by questionKey. Never one about main's history, which grows.
  unanswerable: ReadonlySet<string>;
  // The next job finds more answers than this one did.
  hasLearned(): boolean;
}

// `tip` is the main that this job judges by. `mayAsk`: whether there is time for one more question about this spec.
export function evidenceBySpec(git: Git, main: { name: string; tip: string }, store?: AnswerStore, mayAsk: (spec: string) => boolean = () => true): SpecEvidence {
  let hasLearned = false;
  const learning = store && { find: store.find, keep(...answer: Parameters<AnswerStore["keep"]>) { hasLearned = true; store.keep(...answer); } };
  const book = answerBook(git, { name: main.name, rev: main.tip }, broughtOnce(git), learning);
  const doubts = new Map<string, Set<Doubt>>(), stops = new Map<string, GitStop>(), hung = new Set<string>(), withheld = new Set<string>(), unanswerable = new Set<string>();
  const hearsOf = (spec: string, hears?: Hears): Hears => (why, question, stop) => {
    if ((why === "missing" || why === "cut clone") && question.asks !== "on main") unanswerable.add(questionKey(question));
    if (stop && !stops.has(spec)) stops.set(spec, stop);
    if (stop?.why === "too slow") hung.add(spec);
    doubts.set(spec, (doubts.get(spec) ?? new Set()).add(why));
    hears?.(why, question, stop);
  };
  const askingOf = (spec: string) => {
    const hears = hearsOf(spec);
    // One that hangs would hang again at its next question.
    return book.asking((why, question, stop) => void (why === "not asked" ? withheld.add(spec) : hears(why, question, stop)), () => !hung.has(spec) && mayAsk(spec));
  };
  return {
    doubts, stops, withheld, unanswerable,
    hasLearned: () => hasLearned,
    answers: askingOf,
    asking(spec) {
      const answers = askingOf(spec);
      return { isAncestor: ancestryFrom(answers), evidence: evidenceFrom(answers) };
    },
    kept(spec, hears) {
      const answers = book.kept(hearsOf(spec, hears));
      return { isAncestor: keptAncestry(answers), evidence: keptEvidence(answers) };
    },
  };
}
