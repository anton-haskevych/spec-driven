import { isSpecDocPath } from "../core/spec-folders";
import type { Contained } from "./delivery-history";
import type { AnswerStore } from "./git-answer-store";
import { outlivesMain, pathsOf, type Question } from "./git-answer-rules";

// What Git said, as the rules of proof ask for it, and what can be read of it without a Git.

// Why nobody knows. "missing": this clone lacks a commit. "failed": Git gave no answer. "not asked": whoever wants to know may
// not ask, and nobody did before.
export type Unknown = "missing" | "failed" | "not asked";
// "cut clone": there is an answer, and a clone with all of the history could give another one.
export type Doubt = Unknown | "cut clone";
export type Hears = (why: Doubt, question: Question, stop?: GitStop) => void;

// Why Git gave no answer, and how it said so.
export interface GitStop {
  why: "GitHub was silent" | "too slow" | "unreadable";
  raw: string;
}

export interface GitAnswers {
  // `comesFrom`: the ref of origin that has `tip`, for a clone that lacks it.
  isIn(sha: string, tip: string, comesFrom?: string): Contained;
  isOnMain(sha: string): Contained;
  addedPaths(sha: string, head: string): readonly string[] | "unknown";
  changedPaths(sha: string): readonly string[] | "unknown";
}

// For whatever may run again and again: it starts no process.
export interface KeptAnswers extends GitAnswers {
  readonly neverAsks: true;
}

export const isNoCode = (paths: readonly string[]) => paths.every(isSpecDocPath);

export type Heard = { answer: string; isFromCutClone?: true } | { unknown: "missing" | "not asked" } | { unknown: "failed"; stop: GitStop };
export type Find = (question: Question, comesFrom?: string) => Heard;
export interface Main { name: string; rev: string }

// An answer about an older main moves on to this one when that has everything of the old one. Otherwise main was rewritten.
export function storedFor(store: Pick<AnswerStore, "find">, question: Question, main: string, find: Find): { answer: string; isOfOlderMain?: true } | undefined {
  const row = store.find(question);
  if (!row) return undefined;
  if (row.main === undefined || row.main === main) return { answer: row.answer };
  if (!outlivesMain(question, row.answer, isNoCode)) return undefined;
  const link = find({ asks: "in commit", about: row.main, against: main });
  return "answer" in link && link.answer === "yes" ? { answer: row.answer, isOfOlderMain: true } : undefined;
}

const storedOnly = (store: Pick<AnswerStore, "find">, main: Main): Find => {
  const find: Find = (question) => storedFor(store, question, main.rev, find) ?? { unknown: "not asked" };
  return find;
};

// For a reader that has no Git and saves nothing.
export const storedAnswers = (store: Pick<AnswerStore, "find">, main: Main): KeptAnswers => ({ ...readerOf(storedOnly(store, main), main.name), neverAsks: true });

// The same, with the best that could still come out of each question that is open. What is proven by these may turn out to be proven.
export function hopefulAnswers(store: Pick<AnswerStore, "find">, main: Main, isOpen: (question: Question) => boolean): GitAnswers {
  const stored = storedOnly(store, main);
  return readerOf((question) => {
    const found = stored(question);
    return "answer" in found || !isOpen(question) ? found : { answer: BEST[question.asks] };
  }, main.name);
}

const BEST: Record<Question["asks"], string> = { "in commit": "yes", "on main": "yes", "paths added": "[]", "paths changed": "[]" };

export function readerOf(find: Find, main: string, hears: Hears = () => {}): GitAnswers {
  const answerTo = (question: Question, comesFrom?: string): string | undefined => {
    const found = find(question, comesFrom);
    if ("answer" in found) {
      if (found.isFromCutClone) hears("cut clone", question);
      return found.answer;
    }
    hears(found.unknown, question, "stop" in found ? found.stop : undefined);
    return undefined;
  };
  const yesOrNo = (question: Question, comesFrom?: string): Contained => {
    const answer = answerTo(question, comesFrom);
    return answer === undefined ? "unknown" : answer === "yes" ? "yes" : "no";
  };
  const paths = (question: Question) => {
    const answer = answerTo(question);
    return answer === undefined ? "unknown" : pathsOf(answer);
  };
  return {
    isIn: (about, against, comesFrom) => yesOrNo({ asks: "in commit", about, against }, comesFrom),
    isOnMain: (about) => yesOrNo({ asks: "on main", about, against: main }, main),
    addedPaths: (about, against) => paths({ asks: "paths added", about, against }),
    changedPaths: (about) => paths({ asks: "paths changed", about }),
  };
}
