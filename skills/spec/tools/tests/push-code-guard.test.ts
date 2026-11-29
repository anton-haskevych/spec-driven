import { describe, expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { codeOnDefaultBranch } from "../publish/push";
import { stubRunner } from "./stub-runner";

const guard = (reply: { code?: number; stdout?: string; stderr?: string }) => codeOnDefaultBranch(gitAt("/repo", stubRunner([[["git", "log"], reply]])), "main", "o..HEAD");

describe("codeOnDefaultBranch", () => {
  test("spec docs pass, code is refused by name", () => {
    expect(guard({ stdout: "\ndocs/specs/a/x.md\0" })).toBeUndefined();
    expect(guard({ stdout: "\ndocs/specs/a/x.md\0src/app.ts\0" })).toContain("outside docs/specs (src/app.ts)");
  });

  test("a log it can't read refuses instead of reading as no code", () => {
    expect(guard({ code: 128, stderr: "fatal: bad revision 'o..HEAD'" })).toBe("can't read main's unpushed commits (fatal: bad revision 'o..HEAD') — not pushing to main");
  });
});
