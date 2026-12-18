import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { planCommand } from "../commands/plan";
import { questionDocPath } from "../plan/kinds";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { fakeCheckout, joinDeps } from "./command-deps";
import { claim } from "./factories";
import { seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc, task } from "./record-factories";
import { createTree, joinedFiles, withSettings, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

function fixture() {
  withSettings(tree);
  tree.write(".git/HEAD", "");
  const checkout = fakeCheckout({ commonDir: join(realpathSync(tree.root), ".git"),
    answers: [[["git", "ls-remote", "--refs", "origin", "refs/spec-claims/*"], {}]] });
  const phases = [
    phaseDoc({ gate: "outward", tasks: [task({ gate: true, text: "Gate: Publish" })] }),
    phaseDoc({ id: "2", tasks: [task({ id: "2.1", text: "Hidden implementation detail" })] }),
  ];
  joinedFiles(tree, phases);
  seedRecord(checkout.record, { [META_PATH]: { layout: RECORD_LAYOUT }, ...joinedDocs("alpha", phases, { layout: RECORD_LAYOUT }) });
  const run = (...args: string[]) => planCommand(tree.root, args, joinDeps(checkout));
  return { ...checkout, run, phases };
}

test("show distinguishes answered and pending gates and finds incoming deployment waits without expanding unrelated work", async () => {
  const { run, record } = fixture();
  const consumer = phaseDoc({ needsDeployed: ["alpha#1"], tasks: [task({ gate: true, text: "Gate: Other" })] });
  joinedFiles(tree, [consumer], "beta");
  const question = questionDoc({ about: "alpha#1:1.1", kind: "gate", question: "Publish?" });
  const tip = seedRecord(record, {
    ...joinedDocs("beta", [consumer], { layout: RECORD_LAYOUT }),
    [questionDocPath("alpha", "q1")]: question,
    [questionDocPath("beta", "q1")]: { ...question, about: "beta#1:1.1", answer: { text: "Yes", by: "Editor", at: question.askedAt } },
  });
  tree.write("docs/specs/alpha/phases/phase-1.md", "- [x] Gate: Publish\n");
  tree.write(".git/spec-board/claims/alpha#1.json", JSON.stringify(claim()));
  const result = await run("show", "alpha", "--phase", "1", "--json");
  expect(result).toContain("beta Phase 1 needs-deployed alpha#1");
  expect(result).not.toContain("Hidden implementation detail");
  expect(JSON.parse(result)).toMatchObject({ warnings: [expect.stringContaining("ahead")], phases: [
    { assignments: [expect.stringContaining("session-1")], tasks: [{ id: "1.1", done: false, approval: "pending" }] },
  ] });
  expect(await run("show", "beta")).toContain("1.1 approved");
  expect(record.tip).toBe(tip);
});

test("an unavailable joined source never offers the frozen list", async () => {
  const { run } = fixture();
  const result = await planCommand(tree.root, ["show", "alpha"], joinDeps({ seams: { recordPorts: () => undefined } }));
  expect(result).toContain("board plan for alpha is unavailable");
  expect(await run("show", "alpha")).toContain("1.1 pending");
});

test("one preview resolves the actual tasks and checks only the final graph without writing it", async () => {
  const { run, record } = fixture();
  const before = record.tip;
  const changes = [
    { setPhase: { phase: "1", fields: { needs: ["2"] } } },
    { setPhase: { phase: "2", fields: { needs: ["1"] } } },
    { setPhase: { phase: "1", fields: { needs: [] } } },
    { moveRemainingTasks: { fromPhase: "2", toPhase: "1" } },
    { addPhase: { title: "Host", tasks: ["Deploy"], edges: { needs: ["1"] } } },
  ];
  const preview = (edits: object[]) => run("revise", "alpha", "--file",
    tree.write("changes.json", JSON.stringify({ planVersion: 1, changes: edits })));
  const result = await preview(changes);
  expect(result).toContain("2.1 moved to phase 1");
  expect(JSON.parse(result).affected).toContainEqual(expect.objectContaining({
    spec: "alpha", phase: "2", before: expect.objectContaining({ tasks: [expect.objectContaining({ id: "2.1", text: "Hidden implementation detail" })] }),
    after: expect.objectContaining({ needs: ["1"], tasks: [] }),
  }));
  expect(await preview(changes.slice(0, 2))).toContain("cycle");
  expect(await preview([{ moveTasks: { fromPhase: "1", toPhase: "2", tasks: ["2.1"] } }])).toContain("source");
  expect(record.tip).toBe(before);
});

test("transfer keeps original gate identity and redirects a deployment wait without granting approval", async () => {
  const { run, record } = fixture();
  const target = phaseDoc();
  const consumer = phaseDoc({ id: "2", needsDeployed: ["alpha#1"] });
  joinedFiles(tree, [target, consumer], "beta");
  const tip = seedRecord(record, { ...joinedDocs("beta", [target, consumer], { layout: RECORD_LAYOUT }),
    [questionDocPath("alpha", "q1")]: questionDoc({ kind: "gate", about: "alpha#1:1.1" }) });
  const changes = [
    { moveRemainingTasks: { fromPhase: "1", toSpec: "beta", toPhase: "1" } },
    { retirePhase: { phase: "1", replacedBy: "beta#1", reason: "Calendar now owns publication" } },
  ];
  const file = tree.write("transfer.json", JSON.stringify({ planVersion: 1, changes }));
  expect(await run("revise", "alpha", "--file", file)).toContain("outside");
  const result = JSON.parse(await run("revise", "alpha", "--file", file, "--also", "beta"));
  expect(result.affected).toContainEqual(expect.objectContaining({
    spec: "beta", phase: "2", after: expect.objectContaining({ needsDeployed: ["1"] }),
  }));
  expect(result.affected.find((row: { spec: string; phase: string }) => row.spec === "beta" && row.phase === "1").after.tasks)
    .toEqual([task(), { id: "1.2", origin: "alpha#1:1.1", text: "Gate: Publish", gate: true, done: false }]);
  expect(result.questions.beta).toEqual([expect.objectContaining({ about: "beta#1:1.2" })]);
  expect(record.tip).toBe(tip);
});
