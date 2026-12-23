import { afterAll, beforeAll, describe, test } from "bun:test";
import { isolatedRunner, type TestRepo, type WorkingCopy } from "./git-repo";
import { joinedRepo } from "./joined-repo";
import { exchangeQuestion } from "./managed-questions-git";

const REAL_GIT_MS = 30_000;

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
