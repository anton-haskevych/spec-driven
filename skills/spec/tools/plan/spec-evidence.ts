import type { Git } from "../core/git";
import { answerBook, type Doubt, type GitAnswers, type Hears } from "./git-answers";
import type { AnswerStore } from "./git-answer-store";
import { broughtOnce, evidenceFrom, keptEvidence, type KeptEvidence } from "./merge-evidence";
import type { JudgedBy } from "./seen-prs";

export interface KeptBy extends JudgedBy {
  evidence: KeptEvidence;
}

// What one job knows from Git about many specs, and whose question stayed open.
export interface SpecEvidence {
  asking(spec: string): JudgedBy;
  kept(spec: string, hears?: Hears): KeptBy;
  answers(spec: string): GitAnswers;
  // Only specs about which something is unknown or unsure.
  doubts: ReadonlyMap<string, ReadonlySet<Doubt>>;
}

// `tip` is the main that this job judges by.
export function evidenceBySpec(git: Git, main: { name: string; tip: string }, store?: AnswerStore): SpecEvidence {
  const book = answerBook(git, { name: main.name, rev: main.tip }, broughtOnce(git), store);
  const doubts = new Map<string, Set<Doubt>>();
  const hearsOf = (spec: string, hears?: Hears): Hears => (why) => {
    doubts.set(spec, (doubts.get(spec) ?? new Set()).add(why));
    hears?.(why);
  };
  const ancestryOf = (answers: GitAnswers) => (sha: string, of: string) => answers.isIn(sha, of) === "yes";
  return {
    doubts,
    answers: (spec) => book.asking(hearsOf(spec)),
    asking(spec) {
      const answers = book.asking(hearsOf(spec));
      return { isAncestor: ancestryOf(answers), evidence: evidenceFrom(answers) };
    },
    kept(spec, hears) {
      const answers = book.kept(hearsOf(spec, hears));
      return { isAncestor: ancestryOf(answers), evidence: keptEvidence(answers) };
    },
  };
}
