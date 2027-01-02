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
// "cut clone": there is an answer, and a clone with all of the history could give another one.
export type Doubt = Unknown | "cut clone";
export type Hears = (why: Doubt) => void;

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

// Brings a ref from origin. "came": just now. "not needed": nobody has to look again.
export type Bring = (ref: string, isNeeded?: () => boolean) => "came" | "not needed" | "failed";

type Heard = { answer: string; isFromCutClone?: true } | { unknown: Unknown };
type Find = (question: Question, comesFrom?: string) => Heard;
type Said = { answer: string } | { unknown: Exclude<Unknown, "not asked"> };

// `rev` is main as Git is asked about it. Only answers about a full commit can be kept.
export function answerBook(git: Git, main: { name: string; rev: string }, bring: Bring, store?: AnswerStore): AnswerBook {
  const heard = new Map<string, Heard>(), keyOf = (question: Question) => JSON.stringify(question);
  const commits = commitsHere(git, main.rev, bring), isWhole = wholeSince(git);

  function known(question: Question, find: Find): Heard | undefined {
    const key = keyOf(question), now = heard.get(key);
    if (now) return now;
    const answer = store && storedFor(store, question, main.rev, find);
    if (answer === undefined) return undefined;
    heard.set(key, { answer });
    return { answer };
  }
  const keptOnly: Find = (question) => known(question, keptOnly) ?? { unknown: "not asked" };

  // False: a whole clone could keep this one.
  function keep(question: Question, answer: string): boolean {
    const lasts = lastsFor(question, answer, { main: main.rev, isWhole: isWhole.still });
    if (lasts) store?.keep(question, { answer, ...(lasts === "with main" && { main: main.rev }) });
    return lasts !== undefined || !couldLast(question, answer);
  }
  const couldLast = (question: Question, answer: string) => lastsFor(question, answer, { main: main.rev, isWhole: () => true }) !== undefined;
  const commitsCame = () => { for (const [key, answer] of heard) if ("unknown" in answer) heard.delete(key); };
  const ask: Find = (question, comesFrom) => {
    const before = known(question, ask);
    if (before && isSettled(question, before)) return before;
    if (store && question.asks !== "paths changed") isWhole.before();
    const said = commits.ask(question, comesFrom, commitsCame);
    const now: Heard = store && "answer" in said && !keep(question, said.answer) ? { ...said, isFromCutClone: true } : said;
    heard.set(keyOf(question), now);
    return now;
  };
  // Main as a name can move while this runs, and what it has it keeps.
  const isSettled = (question: Question, before: Heard) => !("answer" in before) || before.answer === "yes"
    || couldLast(question, before.answer);

  return {
    asking: (hears) => ({ ...readerOf(ask, main.name, hears), commitsCame() { commits.forget(); commitsCame(); } }),
    kept: (hears) => ({ ...readerOf(keptOnly, main.name, hears), neverAsks: true }),
  };
}

// An answer about an older main moves on to this one when that has everything of the old one. Otherwise main was rewritten.
function storedFor(store: AnswerStore, question: Question, main: string, find: Find): string | undefined {
  const row = store.find(question);
  if (!row || row.main === undefined || row.main === main) return row?.answer;
  if (!outlivesMain(question, row.answer, isNoCode)) return undefined;
  const link = find({ asks: "in commit", about: row.main, against: main });
  if (!("answer" in link) || link.answer !== "yes") return undefined;
  store.keep(question, { answer: row.answer, main });
  return row.answer;
}

// Asks Git, and knows which commits this clone lacks: each leaves every question about it open.
function commitsHere(git: Git, main: string, bring: Bring) {
  const missing = new Set<string>();
  function said(question: Question): Said {
    const commits = commitsOf(question, main);
    if (commits.some((commit) => missing.has(commit))) return { unknown: "missing" };
    const result = askGit(git, question, main);
    if ("answer" in result) return result;
    const lacked = result.code === FATAL ? commits.find((commit) => !hasCommit(git, commit)) : undefined;
    if (lacked === undefined) return { unknown: "failed" };
    missing.add(lacked);
    return { unknown: "missing" };
  }
  return {
    forget: () => missing.clear(),
    // Asking again only helps when what was missing is the tip itself. A commit that a tip here doesn't name isn't in it.
    ask(question: Question, comesFrom: string | undefined, came: () => void): Said {
      const first = said(question), tip = question.asks === "in commit" ? question.against : main;
      if (!("unknown" in first) || first.unknown !== "missing" || !comesFrom) return first;
      const brought = bring(comesFrom, () => missing.has(tip) || !hasCommit(git, tip));
      if (brought !== "came") return brought === "failed" ? { unknown: "failed" } : first;
      missing.clear();
      came();
      return said(question);
    },
  };
}

function readerOf(find: Find, main: string, hears: Hears = () => {}): GitAnswers {
  const answerTo = (question: Question, comesFrom?: string): string | undefined => {
    const found = find(question, comesFrom);
    if ("answer" in found) {
      if (found.isFromCutClone) hears("cut clone");
      return found.answer;
    }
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
