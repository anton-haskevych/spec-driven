import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { HOLD_LABEL } from "../pr/checks/rollup";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { releaseCrews } from "./release-crew";

const LONG = 120_000;

describe("a requested PR in review (real git)", () => {
  let repo: TestRepo;
  let crews: ReturnType<typeof releaseCrews>;
  beforeAll(() => {
    repo = repoWithOrigin("release-reviewed-");
    crews = releaseCrews(repo, isolatedRunner);
  });
  afterAll(() => repo.cleanup());

  // Phases 1 and 2 are finished, and nobody touched 3 to 5.
  async function held(spec: string) {
    const crew = await crews.crewOn(spec, { A: { 1: 1 }, B: { 2: 1 }, C: { 3: 1 }, D: { 4: 1, 5: 1 } });
    const here = crew.at(repo);
    here.run();
    await crew.finish("A", "1.1");
    await crew.finish("B", "2.1");
    await here.release();
    const tree = crew.sitterTree();
    expect(await crew.open(tree)).toContain("PR: #42 opened ready");
    crew.github.ci(42, "SUCCESS");
    crew.github.label(42, HOLD_LABEL);
    return { ...crew, here, tree };
  }

  test("each review starts one worker, a push asks for a new review, and only an approval of this commit leads to the merge", async () => {
    const { here, tree, github, launched, work, fix, merge, release } = await held("reviewed");
    expect(await here.tick()).toContain("Waiting for the review");
    // Nobody works, and the wait still notices a person on github.com.
    expect(await here.quiet()).toBe("heartbeat");
    const asked = github.review(42, "CHANGES_REQUESTED");
    expect(await here.wait()).toBe("PR #42 review changed");
    expect(await here.tick()).toContain(`crew launch babysit reviewed default [hold] --review ${asked}`);

    expect(await here.launchSitter("hold", "--review", String(asked), "--note", "Rename it")).toContain("Launched: background");
    here.sitterIs("working");
    const working = await here.tick();
    expect(working).toContain("Waiting for the PR's worker");
    expect(working).not.toContain("crew launch babysit");
    // It ended without a push: the same review starts nobody again, and the overseer reads why it still waits.
    here.sitterIs("done");
    const unanswered = await here.tick();
    expect(unanswered).toContain(`review ${asked}`);
    expect(unanswered).not.toContain("crew launch babysit");

    expect(await fix(tree, "src/reviewed/renamed.ts")).toContain("pushed");
    github.ci(42, undefined);
    const answered = await here.tick();
    expect(answered).toContain("Waiting for the review");
    expect(answered).not.toContain(`review ${asked}`);
    github.review(42, "APPROVED");
    expect(await here.tick()).toContain("it was approved");
    // The approval was for the commit before this one.
    await fix(tree, "src/reviewed/late.ts");
    expect(await here.tick()).not.toContain("it was approved");
    expect(launched).toEqual([]);

    github.review(42, "APPROVED");
    expect(await here.tick()).toContain("it was approved");
    // The checks that passed were for an older commit too.
    expect(await merge(tree)).toContain("not green");
    github.ci(42, "SUCCESS");
    expect(await merge(tree)).toContain("Merged: #42");
    expect(await here.tick()).toContain("PR #42 merged phases 1, 2");
    expect(release()).toBeUndefined();
    expect(github.pulls).toHaveLength(1);
    expect(["1", "2", "3", "4", "5"].map((id) => work.phase(id).merges?.map(({ number }) => number))).toEqual([[42], [42], undefined, undefined, undefined]);
    expect(launched.toSorted()).toEqual(["3", "4"]);
  }, LONG);

  test("commits nobody recorded are never merged by the PR's worker, and the overseer's word settles them", async () => {
    const { here, tree, github, work, merge, release } = await held("foreign");
    const foreign = work.commit(tree, "src/foreign/late.ts");
    tree.git("push", "-q", "origin", "HEAD");
    expect(await merge(tree)).toContain(`PR #42 is at ${foreign.slice(0, 7)}, and nobody recorded`);
    expect(github.pulls[0]?.state).toBe("OPEN");
    expect(await here.tick()).toContain("nobody recorded who moved it there");

    expect(await here.release("--attribute", foreign, "--by", "pr")).toContain("1 commit belongs to its PR");
    expect(await here.tick()).toContain("Waiting for the review");
    expect(await merge(tree)).toContain("Merged: #42");
    expect(await here.tick()).toContain("PR #42 merged phases 1, 2");
    expect(release()).toBeUndefined();
  }, LONG);
});
