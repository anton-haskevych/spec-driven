import { expect, test } from "bun:test";
import { gitStub, notARepoRunner, strictRunner } from "./stub-runner";

test("runners reject unexpected calls instead of letting a fallback pass", () => {
  expect(() => notARepoRunner.run(["gh", "pr", "view"])).toThrow();
  const runner = strictRunner([[["git", "remote"], { stdout: "origin\n" }]]);
  expect(() => runner.run(["git", "remote", "get-url", "origin"])).toThrow();
  expect(() => gitStub({ commonDir: "/repo/.git" }).run(["git", "remote", "get-url", "origin"])).toThrow();
});
