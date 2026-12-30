import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { prepareCloudBranch } from "../crew/prepare-cloud-branch";
import { changeAtCut, cloudLane, existingLane, integration, lane, phase, pushToMain } from "./cloud-lane";
import { phaseEdges } from "./factories";
import { isolatedRunner } from "./git-repo";

const REAL_GIT_MS = 30_000;

// Another command brings a newer main after this one asked for it. Answers with that one.
function mainMovesWhileRead(it: ReturnType<typeof cloudLane>) {
  const { runner } = it.deps;
  let brought = "", placed = false;
  it.deps.runner = { run(args, options) {
    placed ||= args.includes("push") && args.some(arg => arg.includes(":refs/spec-claims/"));
    if (placed && !brought && args.includes("update-ref") && args.includes("refs/remotes/origin/main")) {
      brought = pushToMain(it, "meanwhile");
      it.repo.git("fetch", "-q", "origin", "+refs/heads/main:refs/remotes/origin/main");
    }
    return runner.run(args, options);
  } };
  return () => brought;
}

test("a dirty lane is refused, and one that conflicts with main starts with the merge left to its worker", async () => {
  using it = cloudLane();
  const folder = existingLane(it), shared = it.remote(integration), published = it.remote(lane);
  folder.write("prerequisite", "local");
  expect(await it.launch()).toContain("unsaved edits");
  folder.commitAll("local prerequisite");
  const local = folder.git("rev-parse", "HEAD");
  const deployed = { owner: undefined, base: undefined, work: "code" as const, edges: phaseEdges(), progress: undefined, producers: [{ spec: "beta", id: "1", until: "deployed" as const, met: true, merges: undefined, deployed: "2026-12-01" }] };
  expect(prepareCloudBranch(gitAt(folder.dir, isolatedRunner), lane, { shared: integration, main: "main" }, ["refs/spec-claims/alpha/2", ""], deployed)).toMatchObject({ ok: false, reason: expect.stringContaining("Conflicts in prerequisite") });
  expect([folder.git("rev-parse", "HEAD"), it.remote(lane)]).toEqual([local, published]);
  const result = await it.launch();
  expect(it.sent, result).toHaveLength(1);
  const { cloud: base, prompt } = it.sent[0]!;
  for (const tip of [local, published, shared]) expect(it.repo.git("merge-base", tip, base)).toBe(tip);
  expect(it.repo.git("merge-base", it.remote("main"), base)).not.toBe(it.remote("main"));
  expect([it.repo.git("show", base + ":prerequisite"), folder.git("status", "--porcelain"), it.remote(integration)]).toEqual(["local", "", shared]);
  for (const part of ["Merge main first", "`prerequisite`", "build on the new prerequisite"]) expect(prompt).toContain(part);
}, REAL_GIT_MS);

test("main can move while it is read and again before the cut", async () => {
  using it = cloudLane();
  const read = mainMovesWhileRead(it);
  changeAtCut(it, "main");
  const result = await it.launch();
  expect(it.sent, result).toHaveLength(1);
  expect(it.repo.git("merge-base", read(), it.sent[0]!.cloud)).toBe(read());
  expect(it.remote("main")).not.toBe(read());
}, REAL_GIT_MS);

test("a phase whose text is not in the lane starts with the text of this computer", async () => {
  using it = cloudLane();
  const folder = it.repo.addWorktree("existing", lane);
  folder.git("rm", "-q", phase);
  folder.commitAll("remove phase text");
  it.repo.write(phase, "# Phase 2\n\n**Goal:** written here and not published.\n");
  const result = await it.launch();
  expect(it.sent, result).toMatchObject([{ prompt: expect.stringContaining("written here and not published") }]);
}, REAL_GIT_MS);
