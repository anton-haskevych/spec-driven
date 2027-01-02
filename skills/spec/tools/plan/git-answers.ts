import type { Git } from "../core/git";
import { hasCommit } from "../core/local-commits";
import type { RunResult } from "../core/run";
import { isSpecDocPath } from "../core/spec-folders";
import type { Contained } from "./delivery-history";
import type { AnswerStore } from "./git-answer-store";
import { lastsFor, outlivesMain, pathsOf, type Question } from "./git-answer-rules";

// Why nobody knows. "missing": this clone lacks a commit. "failed": Git gave no answer. "not asked": whoever wants to know may
// not ask, and nobody did before.
export type Unknown = "missing" | "failed" | "not asked";
export type Hears = (why: Unknown) => void;

export interface GitAnswers {
  // `comesFrom`: the ref of origin that has `tip`, for a clone that lacks it.
  isIn(sha: string, tip: string, comesFrom?: string): Contained;
  isOnMain(sha: string): Contained;
  addedPaths(sha: string, head: string): readonly string[] | "unknown";
  changedPaths(sha: string): readonly string[] | "unknown";
}

export interface AskingAnswers extends GitAnswers {
  // Commits came in, so what was missing may be there.
  commitsCame(): void;
}

// For whatever may run again and again: it starts no process.
export interface KeptAnswers extends GitAnswers {
  readonly neverAsks: true;
}

// What one job heard from Git, in front of what the hub keeps. Each reader is told when something stays unknown.
export interface AnswerBook {
  asking(hears?: Hears): AskingAnswers;
  kept(hears?: Hears): KeptAnswers;
}

export const isNoCode = (paths: readonly string[]) => paths.every(isSpecDocPath);

// True: this brought the ref from origin just now.
export type Bring = (ref: string, isNeeded?: () => boolean) => boolean;

type Heard = { answer: string } | { unknown: Unknown };
type Said = { answer: string } | { unknown: Exclude<Unknown, "not asked"> };

// `rev` is main as Git is asked about it. Only answers about a full commit can be kept.
export function answerBook(git: Git, main: { name: string; rev: string }, bring: Bring, store?: AnswerStore): AnswerBook {
  const heard = new Map<string, Heard>(), missing = new Set<string>();
  const keyOf = (question: Question) => JSON.stringify(question);
  const isWhole = wholeSince(git);

  // An answer about an older main moves on to the new one when that has everything of the old one. Otherwise main was rewritten.
  function stored(question: Question, find: (question: Question) => Heard | undefined): string | undefined {
    const row = store?.find(question);
    if (!row || row.main === undefined || row.main === main.rev) return row?.answer;
    if (!outlivesMain(question, row.answer, isNoCode)) return undefined;
    const link = find({ asks: "in commit", about: row.main, against: main.rev });
    if (!link || !("answer" in link) || link.answer !== "yes") return undefined;
    store?.keep(question, { answer: row.answer, main: main.rev });
    return row.answer;
  }

  function known(question: Question, find: (question: Question) => Heard | undefined): Heard | undefined {
    const key = keyOf(question), now = heard.get(key);
    if (now) return now;
    const answer = stored(question, find);
    if (answer === undefined) return undefined;
    heard.set(key, { answer });
    return { answer };
  }

  const keptOnly = (question: Question) => known(question, keptOnly);

  const commitsCame = () => {
    missing.clear();
    for (const [key, answer] of heard) if ("unknown" in answer) heard.delete(key);
  };

  // A commit that isn't here leaves every question about it open.
  function said(question: Question): Said {
    const commits = commitsOf(question, main.rev);
    if (commits.some((commit) => missing.has(commit))) return { unknown: "missing" };
    const result = askGit(git, question, main.rev);
    if ("answer" in result || result.code !== FATAL) return "answer" in result ? result : { unknown: "failed" };
    const lacked = commits.find((commit) => !hasCommit(git, commit));
    if (lacked !== undefined) missing.add(lacked);
    return { unknown: lacked === undefined ? "failed" : "missing" };
  }

  // Asking again only helps when what was missing is the tip itself. A commit that a tip here doesn't name isn't in it.
  function asked(question: Question, comesFrom: string | undefined): Said {
    const first = said(question), tip = question.asks === "in commit" ? question.against : main.rev;
    if (!("unknown" in first) || first.unknown !== "missing" || !comesFrom || !bring(comesFrom, () => missing.has(tip) || !hasCommit(git, tip))) return first;
    commitsCame();
    return said(question);
  }

  function ask(question: Question, comesFrom?: string): Heard {
    const before = known(question, ask);
    if (before && isSettled(question, before)) return before;
    if (store && question.asks !== "paths changed") isWhole.before();
    const now = asked(question, comesFrom);
    heard.set(keyOf(question), now);
    if (store && "answer" in now) {
      const lasts = lastsFor(question, now.answer, { main: main.rev, isWhole: isWhole.still });
      if (lasts) store.keep(question, { answer: now.answer, ...(lasts === "with main" && { main: main.rev }) });
    }
    return now;
  }

  // Main as a name can move while this runs, and what it has it keeps.
  const isSettled = (question: Question, before: Heard) => !("answer" in before) || before.answer === "yes"
    || lastsFor(question, before.answer, { main: main.rev, isWhole: () => true }) !== undefined;

  return {
    asking: (hears) => ({
      ...readerOf(ask, main.name, hears),
      commitsCame,
    }),
    kept: (hears) => ({ ...readerOf((question) => keptOnly(question) ?? { unknown: "not asked" }, main.name, hears), neverAsks: true }),
  };
}

function readerOf(find: (question: Question, comesFrom?: string) => Heard, main: string, hears: Hears = () => {}): GitAnswers {
  const answerTo = (question: Question, comesFrom?: string): string | undefined => {
    const found = find(question, comesFrom);
    if ("answer" in found) return found.answer;
    hears(found.unknown);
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

// A fetch can cut a clone off or complete it while Git answers. So it has to be whole before and after, and the look after one
// answer is the one before the next.
function wholeSince(git: Git) {
  const isWhole = () => {
    const { code, stdout } = git.run(["rev-parse", "--is-shallow-repository"]);
    return code === 0 && stdout.trim() === "false";
  };
  let last: boolean | undefined;
  return {
    before() { last ??= isWhole(); },
    still() {
      const before = last;
      last = isWhole();
      return before === true && last;
    },
  };
}

function commitsOf(question: Question, main: string): string[] {
  switch (question.asks) {
    case "in commit": return [question.about, question.against];
    case "on main": return [question.about, main];
    case "paths changed": return [question.about, `${question.about}^1`];
    case "paths added": return [question.about, question.against, main];
  }
}

// Git says it to a commit that it lacks, and to much else.
const FATAL = 128;

// The options say what Git does by default. Otherwise one person's settings would decide for every clone of the project.
function askGit(git: Git, question: Question, main: string): { answer: string } | { code: number } {
  const { about } = question;
  switch (question.asks) {
    case "in commit": return contained(git, about, question.against);
    case "on main": return contained(git, about, main);
    case "paths changed": return listed(git.run(["--no-replace-objects", "diff", "--name-only", "--no-renames", "--no-relative", "--ignore-submodules=none", "-z", `${about}^1`, about, "--"]), "silent");
    case "paths added": return listed(git.run(["--no-replace-objects", "log", "--no-merges", "--format=", "--name-only", "--find-renames", "--no-relative", "--ignore-submodules=none", "-z", about, "--not", question.against, main]));
  }
}

function contained(git: Git, sha: string, tip: string): { answer: string } | { code: number } {
  const { code } = git.run(["--no-replace-objects", "merge-base", "--is-ancestor", sha, tip]);
  return code === 0 ? { answer: "yes" } : code === 1 ? { answer: "no" } : { code };
}

// "silent": with a warning beside it the list isn't believed, because a release is decided by it.
function listed({ code, stdout, stderr }: RunResult, silent?: "silent"): { answer: string } | { code: number } {
  const paths = stdout.split("\0");
  // Cut short, or a name that isn't text.
  const isUnread = code !== 0 || (silent && stderr) || paths.pop() !== "" || paths.some((path) => !path.trim() || path.includes("\ufffd"));
  return isUnread ? { code } : { answer: JSON.stringify([...new Set(paths)].sort()) };
}
