import type { Git } from "../core/git";
import { gitFailureReason } from "../core/git";
import { lacksCommit } from "../core/local-commits";
import { ranOutOfTime, type RunResult } from "../core/run";
import type { AnswerStore } from "./git-answer-store";
import { lastsFor, questionKey, type Question } from "./git-answer-rules";
import { readerOf, storedFor, type Find, type GitAnswers, type GitStop, type Heard, type Hears, type KeptAnswers, type Main } from "./stored-answers";

// What one job heard from Git, in front of what the hub keeps. Each reader is told when something stays unknown.
export interface AnswerBook {
  // `mayAsk` is asked before each question. Without leave only what is kept counts.
  asking(hears?: Hears, mayAsk?: () => boolean): GitAnswers;
  kept(hears?: Hears): KeptAnswers;
}

// Brings a ref from origin. "came": just now. "not needed": nobody has to look again.
export type Bring = (ref: string, isNeeded?: () => boolean) => "came" | "not needed" | GitStop;

type Said = Exclude<Heard, { unknown: "missing" | "not asked" }> | { unknown: "missing" };

// `rev` is main as Git is asked about it. Only answers about a full commit can be kept.
export function answerBook(git: Git, main: Main, bring: Bring, store?: AnswerStore): AnswerBook {
  const heard = new Map<string, Heard>();
  const commits = commitsHere(git, main.rev, bring), isWhole = wholeSince(git);

  function known(question: Question, find: Find): Heard | undefined {
    const key = questionKey(question), now = heard.get(key);
    if (now) return now;
    const stored = store && storedFor(store, question, main.rev, find);
    if (!stored) return undefined;
    const { answer } = stored;
    if (stored.isOfOlderMain) store.keep(question, { answer, main: main.rev });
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
  // What was missing may be there now.
  const commitsCame = () => { for (const [key, answer] of heard) if ("unknown" in answer) heard.delete(key); };
  const ask: Find = (question, comesFrom) => {
    const before = known(question, ask);
    if (before && isSettled(question, before)) return before;
    if (store && question.asks !== "paths changed") isWhole.before();
    const said = commits.ask(question, comesFrom, commitsCame);
    const now = store && "answer" in said && !keep(question, said.answer) ? unkept(question, said) : said;
    heard.set(questionKey(question), now);
    return now;
  };
  // Only a clone that says it is cut off is one.
  const unkept = (question: Question, said: { answer: string }): Heard => {
    const failed = isWhole.failed();
    return failed ? { unknown: "failed", stop: stopOf(question, failed) } : { ...said, isFromCutClone: true };
  };
  // Main as a name can move while this runs, and what it has it keeps.
  const isSettled = (question: Question, before: Heard) => !("answer" in before) || before.answer === "yes"
    || couldLast(question, before.answer);

  return {
    asking: (hears, mayAsk = () => true) => readerOf((question, comesFrom) => (mayAsk() ? ask : keptOnly)(question, comesFrom), main.name, hears),
    kept: (hears) => ({ ...readerOf(keptOnly, main.name, hears), neverAsks: true }),
  };
}

// Asks Git, and knows which commits this clone lacks: each leaves every question about it open.
function commitsHere(git: Git, main: string, bring: Bring) {
  const missing = new Set<string>();
  function said(question: Question): Said {
    const commits = commitsOf(question, main);
    if (commits.some((commit) => missing.has(commit))) return { unknown: "missing" };
    const result = askGit(git, question, main);
    if ("answer" in result) return result;
    for (const commit of result.failed.code === FATAL ? commits : []) {
      const lacks = lacksCommit(git, commit);
      if (lacks === false) continue;
      if (lacks !== true) return { unknown: "failed", stop: stopOf(question, lacks) };
      missing.add(commit);
      return { unknown: "missing" };
    }
    return { unknown: "failed", stop: stopOf(question, result.failed) };
  }
  return {
    // Asking again only helps when what was missing is the tip itself. A commit that a tip here doesn't name isn't in it.
    ask(question: Question, comesFrom: string | undefined, came: () => void): Said {
      const first = said(question), tip = question.asks === "in commit" ? question.against : main;
      if (!("unknown" in first) || first.unknown !== "missing" || !comesFrom) return first;
      const brought = bring(comesFrom, () => missing.has(tip) || lacksCommit(git, tip) !== false);
      if (typeof brought === "object") return { unknown: "failed", stop: brought };
      if (brought !== "came") return first;
      missing.clear();
      came();
      return said(question);
    },
  };
}

// A fetch can cut a clone off or complete it while Git answers. So it has to be whole before and after, and the look after one
// answer is the one before the next.
function wholeSince(git: Git) {
  const look = () => {
    const result = git.run(["rev-parse", "--is-shallow-repository"]);
    return { isWhole: result.code === 0 && result.stdout.trim() === "false", ...(result.code !== 0 && { failed: result }) };
  };
  let last: ReturnType<typeof look> | undefined, failed: RunResult | undefined;
  return {
    before() {
      failed = undefined;
      if (!last || last.failed) last = look();
    },
    still() {
      const before = last;
      last = look();
      failed = before?.failed ?? last.failed;
      return before?.isWhole === true && last.isWhole;
    },
    // The look that gave no answer, of those for the question at hand.
    failed: () => failed,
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
function askGit(git: Git, question: Question, main: string): { answer: string } | { failed: RunResult } {
  const { about } = question;
  switch (question.asks) {
    case "in commit": return contained(git, about, question.against);
    case "on main": return contained(git, about, main);
    case "paths changed": return listed(git.run(["--no-replace-objects", "diff", "--name-only", "--no-renames", "--no-relative", "--ignore-submodules=none", "-z", `${about}^1`, about, "--"]), "silent");
    case "paths added": return listed(git.run(["--no-replace-objects", "log", "--no-merges", "--format=", "--name-only", "--find-renames", "--no-relative", "--ignore-submodules=none", "-z", about, "--not", question.against, main]));
  }
}

function contained(git: Git, sha: string, tip: string): { answer: string } | { failed: RunResult } {
  const result = git.run(["--no-replace-objects", "merge-base", "--is-ancestor", sha, tip]);
  return result.code === 0 ? { answer: "yes" } : result.code === 1 ? { answer: "no" } : { failed: result };
}

const stopOf = ({ asks, about }: Question, result: RunResult): GitStop =>
  ({ why: ranOutOfTime(result) ? "too slow" : "unreadable", raw: `${asks} ${about}: ${gitFailureReason(result.stderr) || `exit ${result.code}`}` });

// "silent": with a warning beside it the list isn't believed, because a release is decided by it.
function listed(result: RunResult, silent?: "silent"): { answer: string } | { failed: RunResult } {
  const { code, stdout, stderr } = result, paths = stdout.split("\0");
  // Cut short, or a name that isn't text.
  const isUnread = code !== 0 || (silent && stderr) || paths.pop() !== "" || paths.some((path) => !path.trim() || path.includes("\ufffd"));
  return isUnread ? { failed: result } : { answer: JSON.stringify([...new Set(paths)].sort()) };
}
