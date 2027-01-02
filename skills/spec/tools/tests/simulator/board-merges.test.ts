import { expect, test } from "bun:test";
import { loadBoardInputs } from "../../board/load";
import { valueOf } from "../hub-fixture";
import { manyFolders } from "../many-folders";
import { manyMerges } from "../many-merges";
import { mergedWork, type MergedWork } from "../merged-work";
import { specDocPath } from "../../plan/kinds";

// The same PR on a spec that has a branch of its own, cut before anybody saved when.
function cutAgain(work: MergedWork): MergedWork {
  const path = specDocPath(work.spec);
  return { ...work, docs: { ...work.docs, [path]: { ...work.docs[path] as object, specBranch: { cutFrom: work.merge, shipAlone: [] } } } };
}

test("merged PRs cost a board load no Git, however many. They show as merged, and what may still be proven is owed", async () => {
  const load = async (merged: readonly MergedWork[]) => {
    using at = manyFolders(3, undefined, merged);
    const show = () => loadBoardInputs(at.root, { local: false, readNow: "nothing" }, at.deps, at.deps.now()).then(valueOf);
    await show();
    const from = at.asked.length, { prDocs, owedMerges } = await show();
    return { asked: at.asked.slice(from).map((line) => line.replace(/^\S* /, "")), prDocs, owedMerges };
  };
  const merged = [mergedWork("merged", 1), mergedWork("beside", 2), mergedWork("done", 3), cutAgain(mergedWork("merged", 4))];
  const none = await load([]), all = await load(merged);
  expect(none.asked.length).toBeGreaterThan(0);
  expect(all.asked).toEqual(none.asked);
  expect(all.prDocs.get("merged-1")).toMatchObject([{ number: 1, state: "merged" }]);
  expect(all.owedMerges?.map(({ spec, phases }) => `${spec} ${phases}`).sort()).toEqual(["beside-2 1", "merged-1 1", "merged-4 1"]);
});

test("a merge is owed until a settle looked at it. After that the answer stays, whatever else moves", async () => {
  using at = manyMerges({ merged: 1, ahead: 1, beside: 1, missing: 1, stacked: 1 });
  expect(at.boardOwes()).toEqual(["ahead", "beside", "merged", "missing", "stacked"]);
  await at.untilStill();
  expect(at.boardOwes()).toEqual([]);
  at.takes("beside");
  expect(at.boardOwes()).toEqual([]);
  at.mainMoves();
  expect(at.boardOwes(), "main may have that merge now").toEqual(["ahead"]);
  await at.untilStill();
  expect(at.docOf("ahead", "phases/1")).toMatchObject({ merges: [{}] });
  expect(at.boardOwes()).toEqual([]);
});

test("a settle whose Git fails leaves the merge owed", async () => {
  using at = manyMerges({ stacked: 1 });
  at.gitFails("merge-base");
  await at.settle();
  expect(at.boardOwes()).toEqual(["stacked"]);
  at.gitFails(undefined);
  await at.settle(5 * 60_000);
  expect(at.boardOwes()).toEqual([]);
});
