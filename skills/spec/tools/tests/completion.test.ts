import { forgetClaims, holdInHub } from "./claims-in-hub";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { completionProblem, delivered } from "../crew/completion";
import { prDocPath, questionDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { summarizeChecks } from "../pr/checks/checks";
import { CLAIM_REFS } from "../claims/remote-payload";
import { RECORD_REF } from "../record/layout";
import { fastCrewDeps } from "./crew-fake-deps";
import { claim } from "./factories";
import { viewOf } from "./fake-record";
import { check, rules } from "./pr-factories";
import { joinedDocs, phaseDoc, prDoc, questionDoc, task } from "./record-factories";
import { gitAt } from "../core/git";
import { gitStub } from "./stub-runner";
import { clearUnsent, saveUnsent } from "./unsent-fixture";
import { createTree, type Tree } from "./tree";

const head = "a".repeat(40);
const complete = phaseDoc({ code: false, tasks: [task({ done: true })] });
const docs = joinedDocs("alpha", [complete], { layout: 4 });

let tree: Tree, root: string;
beforeEach(() => { tree = createTree("completion-"); root = realpathSync(tree.root); });
afterEach(() => tree.cleanup());

// Why the crew on alpha can't end yet, from a board that origin still has unless it says otherwise.
function problem(input: Record<string, unknown>, { live = true, moved = "" } = {}) {
  const view = viewOf(input);
  const plans = planSourceOf({ kind: "read", view, live });
  const state = plans.state({ name: "alpha", dir: root });
  const tip = view.tip.kind === "at" ? view.tip.sha : "";
  const deps = fastCrewDeps(root, { gitAnswers: [[["git", "ls-remote", "--refs", "origin", RECORD_REF, CLAIM_REFS + "/alpha/*"], { stdout: (moved || tip) + "\t" + RECORD_REF }]] });
  return completionProblem("alpha", { plans, states: new Map([["alpha", state]]), claims: [], unlanded: [] }, root, deps);
}

test("a crew ends only when the whole published plan is done and nobody waits for an answer", () => {
  expect(problem(docs)).toBeUndefined();
  expect(problem(joinedDocs("alpha", [complete], { phases: ["1", "2"] }))).toBeDefined();
  expect(problem(docs, { live: false })).toBe("current published board unavailable");
  const path = questionDocPath("alpha", "q1");
  for (const question of [{}, questionDoc({ about: "alpha#1" }), questionDoc({ about: "alpha#2", answer: { by: "me", at: "now", text: "yes" } })])
    expect(problem({ ...docs, [path]: question })).toBeDefined();
});

test("a change that is still on its way, a claim here and a board that moved keep the crew", () => {
  const git = gitAt(root, gitStub({ commonDir: join(root, ".git") }));
  const queue = (spec: string) => saveUnsent(git, { command: "tick", args: { spec } });
  queue("beta");
  queue("alpha");
  expect(problem(docs)).toContain("unpublished board change");
  clearUnsent(git);
  expect(problem(docs)).toBeUndefined();
  expect(problem(docs, { moved: "b".repeat(40) })).toContain("published board or ownership changed");
  const runner = gitStub({ commonDir: join(root, ".git") });
  holdInHub(gitAt(root, runner), claim({ spec: "alpha", phase: "1", workspace: root }));
  expect(problem(docs)).toBe("local ownership unresolved");
  forgetClaims(gitAt(root, runner));
});

test("finished code has to be delivered first", () => {
  const code = joinedDocs("alpha", [{ ...complete, code: true }], { layout: 4 });
  const pr = prDoc({ group: "default", branch: "feat/alpha", number: 7, state: "open" });
  const path = prDocPath("alpha", "default");
  expect(problem(code)).toContain("PR delivery unverified");
  expect(problem({ ...code, [path]: pr })).toContain("PR delivery unverified");
  expect(problem({ ...code, [path]: { ...pr, state: "merged" } })).toBeUndefined();
});

test("review delivery needs green checks on the recorded held head", () => {
  const doc = prDoc({ state: "open", number: 5, branch: "feat/alpha", headRefOid: head });
  const row = { number: 5, branch: doc.branch, url: "url", draft: false, state: "OPEN" as const, headRefOid: head,
    labels: ["hold-for-review"], checks: summarizeChecks([check()], rules()) };
  expect(delivered(doc, [row])).toBeTrue();
  for (const change of [{ headRefOid: "b".repeat(40) }, { checks: undefined }, { labels: [] }, { review: "approved" as const }, { review: "changes-requested" as const },
    { checks: summarizeChecks([check({ bucket: "fail" })], rules()) }])
    expect(delivered(doc, [{ ...row, ...change }])).toBeFalse();
  expect(delivered(doc, [row], "auto")).toBeFalse();
});

const setup = phaseDoc({ id: "2", code: false, work: "setup" });
const deliveredWith = (phase: typeof setup) => joinedDocs("alpha", [complete, phase], { layout: 4 });

test("open setup can outlast delivery while unsorted work, unpushed changes and approvals still hold", () => {
  expect(problem(deliveredWith(setup))).toBeUndefined();
  expect(problem(deliveredWith({ ...setup, work: undefined }))).toBeDefined();
  expect(problem(deliveredWith({ ...setup, tasks: [task({ id: "2.1", done: true, unpushed: true })] }))).toBeDefined();
  expect(problem(deliveredWith({ ...setup, tasks: [task({ id: "2.1", text: "Gate: approve launch" })] }))).toBeDefined();
  expect(problem(deliveredWith({ ...setup, gate: "outward" }))).toBeDefined();
});

test("an ask phase can stay open, an unanswered question cannot", () => {
  const ask = deliveredWith({ ...setup, work: "ask" });
  expect(problem(ask)).toBeUndefined();
  expect(problem({ ...ask, [questionDocPath("alpha", "q1")]: questionDoc({ about: "alpha#2" }) })).toBe("unanswered question");
});

test("a check waiting for live code can remain after delivery, unfinished code still holds", () => {
  const check = { ...setup, work: "check" as const, needsDeployed: ["1"] };
  const code = { ...complete, code: true };
  const pr = prDoc({ group: "default", branch: "feat/alpha", number: 7, state: "merged" });
  const board = (done: boolean) => ({ ...joinedDocs("alpha", [{ ...code, tasks: [task({ done })] }, check], { layout: 4 }),
    [prDocPath("alpha", "default")]: pr });
  expect(problem(board(false))).toBeDefined();
  expect(problem(board(true))).toBeUndefined();
});

test("delivery waits for a check while an open follow-up explicitly needs its result", () => {
  const check = { ...setup, work: "check" as const };
  const ask = phaseDoc({ id: "3", work: "ask", code: false, needs: ["2"] });
  expect(problem(joinedDocs("alpha", [complete, check, ask], { layout: 4 }))).toBeDefined();
  expect(problem(joinedDocs("alpha", [complete, check, { ...ask, needs: [] }], { layout: 4 }))).toBeUndefined();
});
