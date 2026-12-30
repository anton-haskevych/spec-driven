import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { pushTogether } from "../publish/atomic-push";
import { stubRunner } from "./stub-runner";

test("only an exact atomic stale spec lease permits rebuilding", () => {
  const spec = "refs/heads/feat/a";
  const lane = "refs/heads/feat/a-pr-a";
  const refs = ["abc:" + lane, "abc:" + spec];
  const sibling = "!\t" + refs[0] + "\t[rejected] (atomic push failed)";
  const stale = "!\t" + refs[1] + "\t[rejected] (stale info)";
  const check = (rows: string[], code = 1) => {
    const runner = stubRunner([[["git", "push"], { stdout: ["To origin", ...rows, "Done", ""].join("\n"), code }]]);
    const updates = [lane, spec].map(ref => ({ ref, sha: "abc", expected: "old" }));
    return pushTogether(gitAt("/repo", runner), updates, spec, { uncertain: "unknown", hooks: false }).kind === "refused";
  };
  expect(check([sibling, stale])).toBeTrue();
  expect(check([sibling, stale], 0)).toBeFalse();
  for (const rows of [[stale], [stale, stale], [sibling, stale.replace("abc", "def")],
    [sibling, stale.replace("stale info", "policy")], [sibling, stale.replace("!", "=")],
    [sibling.replace("atomic push failed", "stale info"), stale], [sibling, stale, "unexpected"]])
    expect(check(rows)).toBeFalse();
});
