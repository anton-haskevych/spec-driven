import { expect, test } from "bun:test";
import { gitAt, type Git } from "../core/git";
import { systemRunner, type Runner } from "../core/run";
import { answersInHub, type AnswerStore } from "../plan/git-answer-store";
import { answerBook } from "../plan/git-answers";
import { gitMergeEvidence, hasShipped } from "../plan/merge-evidence";
import { evidenceBySpec } from "../plan/spec-evidence";
import { fakeHistory } from "./fake-history";
import { hubFolder } from "./hub-fixture";

const id = (letter: string) => letter.repeat(40);
const [root, work, head, merge, later] = ["0", "a", "b", "c", "d"].map(id) as [string, string, string, string, string];
const HISTORY: [string, string[]][] = [[root, []], [work, [root]], [head, [work]], [merge, [root]], [later, [merge]]];

// A clone of these commits. Each Git it starts is noted.
function clone(commits = HISTORY, onFetch: (parents: Map<string, readonly string[]>) => void = () => {}) {
  const history = fakeHistory(new Map(commits)), asked: string[] = [];
  const runner: Runner = { run(argv) {
    asked.push(argv.find((word) => ["merge-base", "fetch", "log", "diff", "cat-file", "rev-parse"].includes(word))!);
    if (argv.includes("fetch")) onFetch(history.parents);
    return history.answer(argv) ?? { code: 0, stdout: "", stderr: "" };
  } };
  return { git: gitAt("/repo", runner), runner, asked, history };
}
const main = (tip: string) => ({ name: "main", rev: tip });
const never = () => "not needed" as const;

test("the next process finds the answers through a hub connection of its own, and asks nothing", () => {
  using folder = hubFolder();
  const first = clone(), asking = answerBook(first.git, main(merge), never, answersInHub(folder.open(), "p")).asking();
  const all = (answers: typeof asking) => [answers.isIn(work, head), answers.isIn(head, work), answers.isOnMain(merge), answers.isOnMain(head), answers.addedPaths(head, work), answers.changedPaths(merge)];
  const said = all(asking);
  expect(said).toEqual(["yes", "no", "yes", "no", [], []]);
  expect(first.asked).toContain("merge-base");
  const next = clone();
  const book = answerBook(next.git, main(merge), never, answersInHub(folder.open(), "p"));
  expect(all(book.asking())).toEqual(said);
  expect(book.kept().isIn(root, later)).toBe("unknown");
  expect(next.asked).toEqual([]);
  expect(answerBook(next.git, main(merge), never, answersInHub(folder.open(), "another project")).kept().isIn(work, head)).toBe("unknown");
});

test("when main moves on, a yes goes along with one question for all, and a no is asked again. A rewritten main takes both back", () => {
  using folder = hubFolder();
  const store = answersInHub(folder.open(), "p");
  const at = (tip: string) => { const here = clone(); return { ...here, book: answerBook(here.git, main(tip), never, store) }; };
  const before = at(merge).book.asking();
  expect([before.isOnMain(root), before.isOnMain(merge), before.isOnMain(later)]).toEqual(["yes", "yes", "no"]);
  const moved = at(later);
  expect(moved.book.kept().isOnMain(merge)).toBe("unknown");
  const asking = moved.book.asking();
  expect([asking.isOnMain(root), asking.isOnMain(merge)]).toEqual(["yes", "yes"]);
  expect(moved.asked.filter((command) => command === "merge-base")).toHaveLength(1);
  expect(asking.isOnMain(later)).toBe("yes");
  expect(at(head).book.asking().isOnMain(merge)).toBe("no");
});

test("a clone that is behind leaves what the hub knows about its own main", () => {
  using folder = hubFolder();
  const hub = folder.open(), store = answersInHub(hub, "p");
  folder.raw((db) => db.run("INSERT INTO synced (project, main_name, main_tip) VALUES ('p', 'main', ?)", [later]));
  const ask = (tip: string) => answerBook(clone().git, main(tip), never, store).asking().isOnMain(later);
  expect([ask(later), ask(merge)]).toEqual(["yes", "no"]);
  expect(answerBook(clone().git, main(later), never, store).kept().isOnMain(later)).toBe("yes");
});

test("a clone without the PR's head brings it, also when another clone answered about it", () => {
  using folder = hubFolder();
  const store = answersInHub(folder.open(), "p"), pr = { number: 7, head };
  expect(evidenceBySpec(clone().git, { name: "main", tip: merge }, store).asking("x").evidence.inHead(head, pr)).toBe("yes");
  const lacking = clone(HISTORY.filter(([sha]) => sha !== head), (parents) => parents.set(head, [work]));
  const evidence = evidenceBySpec(lacking.git, { name: "main", tip: merge }, store);
  expect(evidence.asking("x").evidence.inHead(work, pr)).toBe("yes");
  expect(lacking.asked).toContain("fetch");
  expect(evidence.doubts.size, "nobody has to hear that it was missing first").toBe(0);
});

test.each([["cut off", true, false], ["completed", false, true]])("a clone that is %s while Git answers leaves no answer to others", (_, before, after) => {
  using folder = hubFolder();
  const store = answersInHub(folder.open(), "p"), { git, history } = clone();
  history.clone.isShallow = !before;
  const turning: Git = { ...git, run(args, options) {
    const result = git.run(args, options);
    if (args.some((word) => word === "merge-base")) history.clone.isShallow = !after;
    return result;
  } };
  const book = answerBook(turning, main(merge), never, store);
  expect(book.asking().isIn(head, work)).toBe("no");
  expect(book.kept().isIn(head, work), "the same job knows it").toBe("no");
  expect(store.find({ asks: "in commit", about: head, against: work })).toBeUndefined();
});

test("a hub that can't save loses no answer of this job", () => {
  const broken: AnswerStore = { find: () => undefined, keep: () => {} };
  const book = answerBook(clone().git, main(merge), never, broken);
  expect(book.asking().isIn(work, head)).toBe("yes");
  expect(book.kept().isIn(work, head)).toBe("yes");
});

test("a command that somebody kills never says no", () => {
  expect(systemRunner.run(["sh", "-c", "kill -9 $$"]).code).toBe(137);
});

test("the next command asks nothing about a merge, and a merge that comes with the fetch is on main", () => {
  using folder = hubFolder();
  const before = process.env.SPEC_HUB;
  process.env.SPEC_HUB = folder.root;
  try {
    const command = () => {
      const here = clone(), tips = { main: merge };
      const git = gitAt("/repo", { run(argv) {
        if (argv.includes("get-url")) return { code: 0, stdout: "https://example.test/o/r.git\n", stderr: "" };
        if (argv.includes("--git-common-dir")) return { code: 0, stdout: "/repo/.git\n", stderr: "" };
        if (argv.includes("refs/remotes/origin/main^{commit}")) return { code: 0, stdout: `${tips.main}\n`, stderr: "" };
        if (argv.includes("fetch")) tips.main = later;
        return here.runner.run(argv);
      } });
      return { evidence: gitMergeEvidence(git, "main"), asked: here.asked };
    };
    const ask = ({ evidence }: ReturnType<typeof command>) => [evidence.inHead(work, { number: 7, head }), evidence.inHead(merge, { number: 7, head }), evidence.onDefault(merge)];
    const first = command(), next = command();
    expect(ask(first)).toEqual(["yes", "no", "yes"]);
    expect(first.asked).toContain("merge-base");
    expect(ask(next)).toEqual(["yes", "no", "yes"]);
    expect(next.asked).toEqual([]);
    expect(next.evidence.onDefault(later)).toBe("yes");
  } finally {
    if (before === undefined) delete process.env.SPEC_HUB; else process.env.SPEC_HUB = before;
  }
});

test("another clone's answer doesn't stand for a PR's commits that have to be here", () => {
  const lacking = clone(HISTORY.filter(([sha]) => sha !== head), (parents) => parents.set(head, [work]));
  expect(hasShipped(lacking.git, { number: 7, head })).toBe(true);
  expect(lacking.history.parents.has(head)).toBe(true);
  expect(hasShipped(clone(HISTORY.filter(([sha]) => sha !== head)).git, { number: 7, head })).toBe(false);
});

test.each([["rev-parse", "a clone that is cut off"], ["cat-file", "a commit that is missing"]])("a %s that runs out of time doesn't look like %s", (command) => {
  using folder = hubFolder();
  const here = clone(command === "cat-file" ? HISTORY.filter(([sha]) => sha !== work) : HISTORY);
  const slow: Runner = { run: (argv) => argv.includes(command) ? { code: 124, stdout: "", stderr: "timed out after 20000 ms" } : here.runner.run(argv) };
  const evidence = evidenceBySpec(gitAt("/repo", slow), { name: "main", tip: merge }, answersInHub(folder.open(), "p"));
  expect(evidence.answers("x").isIn(command === "cat-file" ? work : later, head)).toBe("unknown");
  expect(evidence.stops.get("x")).toMatchObject({ why: "too slow" });
  expect([...evidence.unanswerable, evidence.hasLearned()]).toEqual([false]);
});
