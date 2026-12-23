import { expect, test } from "bun:test";
import { staleSpecLease } from "../publish/lane-rejection";

test("only an exact atomic stale spec lease permits rebuilding", () => {
  const spec = "refs/heads/feat/a";
  const refs = ["abc:refs/heads/feat/a-pr-a", "abc:" + spec];
  const sibling = "!\t" + refs[0] + "\t[rejected] (atomic push failed)";
  const stale = "!\t" + refs[1] + "\t[rejected] (stale info)";
  const check = (rows: string[], code = 1) =>
    staleSpecLease({ stdout: ["To origin", ...rows, "Done", ""].join("\n"), stderr: "", code }, refs, spec);
  expect(check([sibling, stale])).toBeTrue();
  expect(check([sibling, stale], 0)).toBeFalse();
  for (const rows of [[stale], [stale, stale], [sibling, stale.replace("abc", "def")],
    [sibling, stale.replace("stale info", "policy")], [sibling, stale.replace("!", "=")],
    [sibling.replace("atomic push failed", "stale info"), stale], [sibling, stale, "unexpected"]])
    expect(check(rows)).toBeFalse();
});
