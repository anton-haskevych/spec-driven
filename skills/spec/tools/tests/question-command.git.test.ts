import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { questionFixture, verifyQuestionLifecycle } from "./fixtures/question-lifecycle";
import { createTree, type Tree } from "./tree";
import { isolatedRunner, type TestRepo, type WorkingCopy } from "./git-repo";
import { joinedRepo } from "./joined-repo";
import { exchangeQuestion } from "./managed-questions-git";
import { installedCodexQuestions } from "./installed-codex-question-cases";
import { pairedQuestions } from "./paired-questions-remote";
import { phaseDoc, task } from "./record-factories";

const REAL_GIT_MS = 30_000;

describe("versioned board questions", () => {
  let tree: Tree;
  let local: ReturnType<typeof questionFixture>;
  beforeAll(() => {
    tree = createTree("question-lifecycle-");
    local = questionFixture(tree);
  });
  afterAll(() => tree.cleanup());
  test("only the current editor's exact reply changes parking history", async () => {
    expect(await verifyQuestionLifecycle(local)).toMatchObject({ answered: 2, unexpected: [] });
  }, 90_000);
});

describe.each(["codex", "claude"] as const)("installed Codex question requests answered by %s", receiver => {
  let repo: TestRepo;
  beforeAll(() => {
    repo = joinedRepo("installed-questions-", [
      phaseDoc({ gate: "design", tasks: [task({ text: "Gate: confirm design", gate: true })] }), phaseDoc({ id: "2" }),
    ]);
  });
  afterAll(() => repo.cleanup());
  test("parks and answers only through current native turns and preserves offline or conflicting work",
    () => installedCodexQuestions(repo, isolatedRunner, receiver === "claude" ? receiver : undefined), 300_000);
});

describe("private paired questions", () => {
  let repo: TestRepo;
  beforeAll(() => {
    repo = joinedRepo("spec-paired-questions-", [
      phaseDoc({ gate: "design", tasks: [task({ text: "Gate: confirm design", gate: true })] }), phaseDoc({ id: "2" }),
    ]);
  });
  afterAll(() => repo.cleanup());
  test("Claude parks, Codex verifies the user answer and both retain their own attribution",
    () => pairedQuestions(repo, isolatedRunner), 90_000);
});

describe("managed questions (real git)", () => {
  let repo: TestRepo;
  let peer: WorkingCopy;
  beforeAll(() => {
    repo = joinedRepo("spec-managed-question-");
    peer = repo.clone("answerer");
  });
  afterAll(() => repo.cleanup());

  test("park and unpark across clones with equal native IDs leave main untouched", () =>
    exchangeQuestion(repo, peer, isolatedRunner), REAL_GIT_MS);
});
