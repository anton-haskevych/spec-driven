import { expect, test } from "bun:test";
import { contains } from "../core/contains-commit";
import { gitAt } from "../core/git";
import { fakeHistory } from "./fake-history";

test("the made-up history tells an ancestor, a sibling and a missing commit apart, as Git does", () => {
  const history = fakeHistory(new Map([["base", []], ["main", ["base"]], ["side", ["base"]]]), new Map([["refs/remotes/origin/main", "main"]]));
  const git = gitAt("/w", { run: (argv) => history.answer(argv) ?? { code: 2, stdout: "", stderr: "" } });
  const inTip = (commit: string, tip: string) => contains(git, tip, commit);
  expect([inTip("base", "main"), inTip("main", "main"), inTip("side", "main"), inTip("main", "base")]).toEqual([true, true, false, false]);
  expect([inTip("gone", "main"), inTip("main", "gone"), inTip("gone", "gone")]).toEqual(["unknown", "unknown", "unknown"]);
  expect([inTip("main", "refs/remotes/origin/main"), inTip("side", "refs/remotes/origin/main")]).toEqual([true, false]);
});
