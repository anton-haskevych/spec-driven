import { expect, test } from "bun:test";
import { checkoutPaths, gitAt } from "../core/git";
import { stubRunner } from "./stub-runner";

test("a checkout observation refuses ambiguous paths and preserves spaces in valid names", () => {
  const paths = (stdout: string, code = 0, stderr = "") =>
    checkoutPaths(gitAt("/work", stubRunner([[["git", "rev-parse"], { stdout, code, stderr }]])));
  const valid = "/tree one\n/repo/.git\n";
  expect(paths(valid, 0, "warning")).toEqual({ top: "/tree one", common: "/repo/.git" });
  for (const invalid of ["/tree\n", "/tree\n.git\n", "tree\n/repo/.git\n", "/tree\n/repo/.git", "/tree\nextra\n/repo/.git\n", "/tree\r\n/repo/.git\n"]) {
    expect(paths(invalid)).toBeUndefined();
  }
  expect(paths(valid, 1)).toBeUndefined();
});
