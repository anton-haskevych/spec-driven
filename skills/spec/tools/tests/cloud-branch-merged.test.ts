import { expect, test } from "bun:test";
import { phaseBranchOf } from "../commands/crew/in-its-name";
import { gitAt } from "../core/git";
import { push } from "../crew/land-cloud";
import { crewDepsOn } from "./crew-fake-deps";
import { worker } from "./crew-native-fixture";
import { hubFolder } from "./hub-fixture";
import { storeMergedPull } from "./merged-pull";
import { stubRunner } from "./stub-runner";

// A cloud worker's commit is not what its folder has open.
const BRANCH = "feat/alpha", FOLDER = "/trees/alpha";

function pushFrom(withMerge: string, commit?: string) {
  using home = hubFolder();
  const hub = home.open(), runner = stubRunner([
    [["git", "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { stdout: "origin/main" }],
    [["git", "symbolic-ref", "--short", "-q", "HEAD"], { stdout: BRANCH }],
    [["git", "rev-parse", "HEAD"], { stdout: "HEAD" }],
    [["git", "rev-list", "--count"], { stdout: "1" }],
    [["git", "cat-file", "-e", "merge^{commit}"], {}],
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor", "merge", withMerge], {}],
  ]);
  storeMergedPull(hub, "crm", BRANCH, "merge");
  const at = phaseBranchOf({ hub, project: "crm" }, crewDepsOn(runner), { ...worker(FOLDER), branch: BRANCH }, FOLDER);
  return push(gitAt(FOLDER, runner), { ...at, gate: (_, leaving) => ({ reason: `would send ${leaving}` }) }, commit);
}

test("a merged branch takes the commit that has the merge, whatever its folder is at", () => {
  const merged = { kind: "waits", reason: `PR #7 of ${BRANCH} is merged` } as const;
  expect([pushFrom("tip", "tip"), pushFrom("HEAD")]).toMatchObject([{ reason: expect.stringContaining("would send tip") }, { reason: expect.stringContaining("would send HEAD") }]);
  expect([pushFrom("HEAD", "tip"), pushFrom("tip")]).toEqual([merged, merged]);
});
