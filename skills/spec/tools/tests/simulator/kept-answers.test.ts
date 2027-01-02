import { expect, test } from "bun:test";
import * as fc from "fast-check";
import { gitAt } from "../../core/git";
import { answersInHub } from "../../plan/git-answer-store";
import { answerBook } from "../../plan/git-answers";
import { isNoCode, type GitAnswers } from "../../plan/stored-answers";
import { fakeHistory } from "../fake-history";
import { hubFolder } from "../hub-fixture";
import { holdsInEveryOrder, LONG_SEARCH_MS } from "./random-orders";

const COMMITS = 9, CODE = "src/app.ts", NOTES = "docs/specs/x/notes.md";
const idOf = (n: number) => n.toString(16).repeat(40);
const ALL = Array.from({ length: COMMITS }, (_, n) => n);

interface Commit { parents: number[]; isCode: boolean }
type Step = { what: "ask" | "main" | "cut" | "whole" | "fails"; clone: 0 | 1; a: number; b: number };

const nth = fc.nat({ max: COMMITS - 1 });
const history: fc.Arbitrary<Commit[]> = fc.tuple(...ALL.map((n): fc.Arbitrary<Commit> => fc.record({
  // Each builds on the one before or on any earlier one, and some join two.
  parents: n === 0 ? fc.constant<number[]>([]) : fc.uniqueArray(fc.oneof(fc.constant(n - 1), fc.nat({ max: n - 1 })), { minLength: 1, maxLength: 2 }),
  isCode: fc.boolean(),
})));
const steps: fc.Arbitrary<Step[]> = fc.array(fc.record({
  what: fc.constantFrom("ask", "ask", "ask", "ask", "ask", "main", "main", "cut", "whole", "fails"), clone: fc.constantFrom(0, 1), a: nth, b: nth,
}), { minLength: 20, maxLength: 60 });

// What the whole history says, worked out without Git's words.
function truthOf(commits: readonly Commit[]) {
  const behind = commits.map(() => new Set<number>());
  commits.forEach(({ parents }, n) => { behind[n] = new Set([n, ...parents.flatMap((parent) => [...behind[parent]!])]); });
  const path = (n: number) => commits[n]!.isCode ? CODE : NOTES;
  return {
    behind, path,
    isIn: (a: number, b: number) => behind[b]!.has(a) ? "yes" : "no",
    addsNoCode: (a: number, b: number, main: number) => ![...behind[a]!].some((n) => !behind[b]!.has(n) && !behind[main]!.has(n) && commits[n]!.parents.length < 2 && commits[n]!.isCode),
  };
}

// A clone without what lies behind `cut`. That commit then looks as if it had made everything.
function cloneOf(commits: readonly Commit[], { behind, path }: ReturnType<typeof truthOf>, cut: number | undefined) {
  const parents = (n: number) => n === cut ? [] : commits[n]!.parents;
  const isTip = (n: number) => !commits.some((each) => each.parents.includes(n)), here = new Set<number>(), left = ALL.filter(isTip);
  for (let n = left.pop(); n !== undefined; n = left.pop()) if (!here.has(n)) { here.add(n); left.push(...parents(n)); }
  const made = fakeHistory(new Map([...here].map((n) => [idOf(n), parents(n).map(idOf)])), undefined,
    new Map([...here].map((n) => [idOf(n), n === cut ? [...new Set([...behind[n]!].map(path))] : [path(n)]])));
  made.clone.isShallow = cut !== undefined;
  return made;
}

test("on any history, cut or not, and wherever main goes, a kept answer is what the whole history says", async () => {
  let found = 0, asked = 0;
  await holdsInEveryOrder(fc.tuple(history, steps), ([commits, order]) => {
    using folder = hubFolder();
    const hub = folder.open(), truth = truthOf(commits), clones = [0, 1].map(() => cloneOf(commits, truth, undefined));
    let main = COMMITS - 1, untilOneFails = Infinity;
    const book = (clone: number) => answerBook(gitAt("/repo", { run(argv) {
      asked++;
      return untilOneFails-- === 0 ? { code: 137, stdout: "", stderr: "" } : clones[clone]!.answer(argv)!;
    } }), { name: "main", rev: idOf(main) }, () => "not needed", answersInHub(hub, "p"));
    const ask = (answers: GitAnswers, a: number, b: number) => ({ isIn: answers.isIn(idOf(a), idOf(b)), isOnMain: answers.isOnMain(idOf(a)), added: answers.addedPaths(idOf(a), idOf(b)), changed: answers.changedPaths(idOf(a)) });
    const check = (a: number, b: number) => {
      const before = asked, { isIn, isOnMain, added, changed } = ask(book(0).kept(), a, b);
      expect(asked, "who may not ask doesn't").toBe(before);
      const wrong = [isIn !== "unknown" && isIn !== truth.isIn(a, b), isOnMain !== "unknown" && isOnMain !== truth.isIn(a, main),
        added !== "unknown" && isNoCode(added) !== truth.addsNoCode(a, b, main), changed !== "unknown" && changed.join() !== truth.path(a)];
      expect(wrong, `${a} against ${b}, main at ${main}`).toEqual([false, false, false, false]);
      found += [isIn, isOnMain, added, changed].filter((answer) => answer !== "unknown").length;
    };
    const does: Record<Step["what"], (step: Step) => void> = {
      // Each time another process.
      ask: ({ clone, a, b }) => { ask(book(clone).asking(), a, b); check(a, b); },
      main: ({ a }) => { main = a; },
      cut: ({ clone, a }) => { clones[clone] = cloneOf(commits, truth, a); },
      whole: ({ clone }) => { clones[clone] = cloneOf(commits, truth, undefined); },
      fails: ({ b }) => { untilOneFails = b % 5; },
    };
    for (const step of order) does[step.what](step);
    for (const a of ALL) for (const b of ALL) check(a, b);
  }, 40);
  // Nothing kept would be true as well.
  expect(found).toBeGreaterThan(1000);
}, LONG_SEARCH_MS);
