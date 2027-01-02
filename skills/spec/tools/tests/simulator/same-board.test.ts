import { expect, test } from "bun:test";
import * as fc from "fast-check";
import { manyMerges } from "../many-merges";
import type { Work } from "../merged-work";
import { task } from "../record-factories";
import { holdsInEveryOrder, LONG_SEARCH_MS } from "./random-orders";

const KINDS: Work[] = ["merged", "ahead", "beside", "missing", "stacked", "elsewhere", "held", "done"];
type Board = ReturnType<typeof manyMerges>;
type Doc = Record<string, unknown> & { tasks: unknown[] };

// Whatever can happen to a board between two settles.
const HAPPENS: Record<string, (at: Board, kind: Work, n: number) => void> = {
  "nothing": () => {},
  "main gets the merges it lacked": (at) => at.mainMoves(),
  "main is rewritten": (at, _, n) => at.mainIsRewritten(n),
  "missing commits arrive": (at) => at.commitsArrive(),
  "the clone is cut": (at) => at.cutsClone(true),
  "the clone is whole again": (at) => at.cutsClone(false),
  "a late tick": (at, kind, n) => at.somebodyWrites([{ kind, file: "phases/1", doc: (now) => {
    const phase = now as Doc, { head, merge, work, spec } = at.workOf(kind);
    return { ...phase, tasks: [...phase.tasks, task({ id: `1.${phase.tasks.length + 1}`, done: true, evidence: `${[head, merge, work][n % 3]} on origin/feat/${spec}` })] };
  } }]),
  "a proof is lost": (at, kind) => at.somebodyWrites([{ kind, file: "phases/1", doc: (now) => {
    const { merges: _merges, deployed: _deployed, ...phase } = now as Doc;
    return phase;
  } }]),
  "another PR opens from the branch": (at, kind, n) => void at.opensAnother(kind, 100 + n),
  "a new policy": (at, _, n) => at.settingsAre(`---\ndocs: main\nboard:\n  record: on\n${n % 2 ? "deploy:\n  paths: [\"infra/**\"]\n" : ""}---\n`),
  "a claim": (at, kind) => at.takes(kind),
  "no claim": (at, kind) => at.givesBack(kind),
};

const story = fc.record({
  works: fc.uniqueArray(fc.constantFrom(...KINDS), { minLength: 3, maxLength: 6 }),
  steps: fc.array(fc.record({ what: fc.constantFrom(...Object.keys(HAPPENS)), on: fc.nat({ max: 5 }), n: fc.nat({ max: 5 }) }), { minLength: 3, maxLength: 9 }),
});

test("whatever happens, a settle with kept answers leaves the board that one leaves which asks Git everything", async () => {
  let found = 0, saved = 0, proven = 0;
  await holdsInEveryOrder(story, async ({ works, steps }) => {
    const wanted = Object.fromEntries(works.map((kind) => [kind, 1]));
    using keeps = manyMerges(wanted);
    using asks = manyMerges(wanted);
    for (const { what, on, n } of [{ what: "nothing", on: 0, n: 0 }, ...steps, { what: "nothing", on: 0, n: 0 }]) {
      for (const at of [keeps, asks]) HAPPENS[what]!(at, works[on % works.length]!, n);
      asks.forgetsAnswers();
      const before = keeps.board(), one = await keeps.settle(), other = await asks.settle();
      expect(keeps.board(), `after ${what}`).toEqual(asks.board());
      saved += (other.git["merge-base"] ?? 0) - (one.git["merge-base"] ?? 0);
      if (JSON.stringify(before) !== JSON.stringify(keeps.board())) found++;
    }
    proven += works.filter((kind) => "merges" in (keeps.docOf(kind, "phases/1") as object)).length;
  }, 10);
  // Two boards on which nothing happens would be the same as well.
  expect(found).toBeGreaterThan(10);
  expect(proven).toBeGreaterThan(10);
  expect(saved).toBeGreaterThan(50);
}, LONG_SEARCH_MS);
