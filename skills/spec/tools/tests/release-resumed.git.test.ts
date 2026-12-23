import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crewRuntime } from "../commands/crew/runtime";
import { phaseDocPath, questionDocPath } from "../plan/kinds";
import { storedGrant, issueGrant } from "../crew/run-authority";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { questionDoc } from "./record-factories";
import { releaseCrews } from "./release-crew";
import type { Lanes } from "./release-repo";

const LONG = 120_000;

describe("after a requested PR merged (real git)", () => {
  let repo: TestRepo;
  let crews: ReturnType<typeof releaseCrews>;
  beforeAll(() => {
    repo = repoWithOrigin("release-resumed-");
    crews = releaseCrews(repo, isolatedRunner);
  });
  afterAll(() => repo.cleanup());

  // Phase 1 is in an open PR of its own request.
  async function opened(spec: string, lanes: Lanes, change?: (crew: Awaited<ReturnType<typeof crews.crewOn>>) => Promise<unknown>) {
    const crew = await crews.crewOn(spec, lanes);
    await change?.(crew);
    const here = crew.at(repo);
    here.run();
    await crew.finish("A", "1.1");
    await here.release();
    const tree = crew.sitterTree();
    expect(await crew.open(tree)).toContain("PR: #42 opened ready");
    return { ...crew, here, tree };
  }

  test("a pause keeps everything where it is; afterwards only work without an approval or a deployment to wait for starts", async () => {
    const { here, work, github, launched, release, spec } = await opened("paused", { A: { 1: 1 }, B: { 2: 1 }, C: { 3: 1 }, D: { 4: 1 } }, ({ work: { write, phase } }) => write([
      { op: "update", path: phaseDocPath("paused", "2"), patch: { needsDeployed: ["1"] } },
      { op: "update", path: phaseDocPath("paused", "3"), patch: { gate: "outward", tasks: phase("3").tasks.map((task) => ({ ...task, text: "Gate: Anton approves the switch", gate: true })) } },
      { op: "create", path: questionDocPath("paused", "q1"), doc: { ...questionDoc({ about: "paused#3:3.1", kind: "gate", question: "Switch it on?" }) } },
    ]));
    expect(await here.paused("pause")).toContain("stood-down");
    github.squash(42);
    expect(await here.tick()).toContain("held while this run is paused");
    expect(release()?.pr).toBe(42);
    expect(launched).toEqual([]);

    expect(await here.paused("resume")).toContain("running");
    const merged = await here.tick();
    expect(merged).toContain("PR #42 merged phase 1");
    expect(release()).toBeUndefined();
    expect(spec().specBranch?.isolated).toBeTrue();
    // The merge approved nothing and deployed nothing.
    expect(launched).toEqual(["4"]);
    expect(work.phase("1").deployed).toBeUndefined();
    expect(work.phase("3").tasks.some(({ done }) => done)).toBeFalse();
    await work.write([{ op: "update", path: phaseDocPath("paused", "1"), patch: { deployed: "2026-12-23" } }]);
    await here.tick();
    expect(launched).toContain("2");
    expect(launched).not.toContain("3");
  }, LONG);

  test("a background pass sees the merge, changes nothing and calls the overseer", async () => {
    const { here, github, launched, release, at, pr } = await opened("passed", { A: { 1: 1 }, B: { 2: 1 } });
    const file = join(here.root, ".git/spec-board/crew/run-passed.md");
    const binding = { repository: join(here.root, ".git"), checkout: here.root, machine: "mac", epoch: "one", revision: "sha256:" + "a".repeat(64), runtime: "claude" as const, generation: "a".repeat(64) };
    writeFileSync(file, issueGrant(readFileSync(file, "utf8"), binding));
    const grant = storedGrant(readFileSync(file, "utf8"))!;
    const pass = at(repo, undefined, { scheduledRuntime: crewRuntime(here.deps), pass: { grant, authorized: () => true, currentPackage: () => true } });
    expect(await pass.tick()).toContain("its next step is yours");
    github.squash(42);
    expect(await pass.tick()).toContain("its next step is yours: run the normal crew tick");
    expect(release()?.pr).toBe(42);
    expect(pr().state).not.toBe("merged");
    expect(launched).toEqual([]);
    expect(await here.tick()).toContain("PR #42 merged phase 1");
    expect(launched).toEqual(["2"]);
  }, LONG);

  test("a merge without the checked commit credits nothing, and the overseer can go on so the work ships next time", async () => {
    const { here, tree, work, github, launched, release } = await opened("replaced", { A: { 1: 1 }, B: { 2: 1 } });
    tree.git("reset", "-q", "--hard", work.cutFrom);
    const other = work.commit(tree, "src/replaced/other.ts");
    tree.git("push", "-q", "--force", "origin", "HEAD");
    github.squash(42);
    const asked = await here.tick();
    expect(asked).toContain(`merged at ${other.slice(0, 7)} without`);
    expect(asked).toContain("crew continue --spec replaced");
    expect(release()?.pr).toBe(42);
    expect(launched).toEqual([]);

    expect(await here.continue()).toContain("Spec branch: crew/replaced-");
    expect(release()).toBeUndefined();
    expect(work.phase("1").merges ?? []).toEqual([]);
    await work.takeIn("A");
    await work.mergeBack("A", "1");
    here.run();
    expect(await here.release()).toContain("one PR for phase 1");
  }, LONG);

  test("continuing by hand when everything has shipped ends the request, and the run can finish", async () => {
    const { here, github, release, launched } = await opened("last", { A: { 1: 1 } });
    github.squash(42);
    expect(await here.continue()).toContain("Nothing is left to continue");
    expect(release()).toBeUndefined();
    expect(await here.tick()).toContain("Finished: last");
    expect(launched).toEqual([]);
  }, LONG);
});
