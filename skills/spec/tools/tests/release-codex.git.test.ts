import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { phaseDocDone } from "../plan/state-source";
import { phaseDocPath, prDocPath, questionDocPath } from "../plan/kinds";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { HOLD_LABEL } from "../pr/checks/rollup";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { prDoc, questionDoc } from "./record-factories";
import { CODEX, codexRoute, releaseCrews, sealedPhases } from "./release-crew";

const LONG = 120_000;
const OPEN = ["3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13"];

// The shape of a real plan: one release and one independent delivery behind it, two phases that so far only have
// documentation (already on main), a protected publication with a pending decision, a working part that is switched off
// and whose last task needs the release itself, and eight phases nobody touched.
describe("an existing mixed plan ships on request from Codex (real git)", () => {
  let repo: TestRepo;
  let crews: ReturnType<typeof releaseCrews>;
  beforeAll(() => {
    repo = repoWithOrigin("release-codex-");
    crews = releaseCrews(repo, isolatedRunner);
  });
  afterAll(() => repo.cleanup());

  async function mixed() {
    const crew = await crews.crewOn("mixed", { A: { 0: 1, 1: 2 }, B: { 2: 1 }, C: { 3: 4 }, D: { 4: 4 }, E: { 5: 3 }, F: { 6: 3, 7: 3 }, G: { 8: 3, 9: 3 }, H: { 10: 3, 11: 3, 12: 4, 13: 4 }, S: { 14: 1 } }, { isolated: true, shipAlone: ["S"] });
    const { work } = crew;
    repo.write("docs/reader.md", "How to read it\n");
    repo.commitAll("docs");
    repo.git("push", "-q", "origin", "main");
    const docs = repo.git("rev-parse", "HEAD");
    const done = (id: string, commit: string, count: number) => work.phase(id).tasks.map((task, at) => (at < count ? { ...task, done: true, evidence: `${commit} on origin/main` } : task));
    const change = (id: string, patch: Partial<PhaseDoc>) => ({ op: "update" as const, path: phaseDocPath("mixed", id), patch });
    const earlier = (number: number, tasks: string[]) => [{ number, head: work.cutFrom, mergedSha: work.cutFrom, tasks }];
    await work.write([
      change("0", { tasks: done("0", work.cutFrom, 1), merges: earlier(40, ["0.1"]) }),
      change("14", { tasks: done("14", work.cutFrom, 1), merges: earlier(39, ["14.1"]) }),
      { op: "create", path: prDocPath("mixed", "pr40"), doc: { ...prDoc({ group: "pr40", number: 40, state: "merged", branch: "feat/mixed", mergedSha: work.cutFrom }) } },
      { op: "update", path: prDocPath("mixed", "S"), patch: { number: 39, state: "merged", mergedSha: work.cutFrom } },
      change("3", { tasks: done("3", docs, 1) }),
      change("4", { gate: "outward", tasks: done("4", docs, 1).map((task) => (task.id === "4.2" ? { ...task, text: "Gate: publish the content", gate: true } : task)) }),
      { op: "create", path: questionDocPath("mixed", "q1"), doc: { ...questionDoc({ about: "mixed#4:4.2", kind: "gate", question: "Publish it?" }) } },
    ]);
    for (const task of ["1.1", "1.2", "2.1"]) await crew.finish(task === "2.1" ? "B" : "A", task);
    await work.build("E", "5.1");
    await crew.finish("E", "5.2");
    return crew;
  }

  test("only finished work ships, approvals and checks stay open, and a second release follows", async () => {
    const crew = await mixed();
    const { work, github, launched } = crew;
    expect(OPEN.flatMap((id) => work.phase(id).tasks.filter(({ done }) => !done))).toHaveLength(33);
    const here = crew.at(repo, undefined, CODEX);
    here.run();
    expect(() => codexRoute("oversee other", "crew", "release", "--spec", "mixed", "--controller", "x")).toThrow();

    // The open task can only pass after the release, so finishing first would never end. The overseer moves it behind.
    expect(await here.release()).toContain("phase 5 is finished first");
    expect(await here.direct("phase", "add", "mixed", "Verify the reader", "--after", "5", "--needs-merged", "5", "--code", "false", "--task", "Verify it on the merged release")).toContain("5a");
    expect(await here.direct("phase", "task", "mixed", "5", "--drop", "5.3")).toContain("5.3");
    expect(await here.tick()).toContain("crew launch babysit mixed default");
    expect(sealedPhases(crew)).toEqual(["1", "2", "5"]);
    expect(launched).toEqual([]);

    const sitter = "babysit mixed default hold";
    expect(codexRoute(sitter, "pr", "open", "mixed", "default")).toEqual(["pr", "open", "mixed", "default"]);
    const tree = crew.sitterTree();
    expect(await crew.open(tree)).toContain("PR: #42 opened ready");
    for (const id of ["0", "3", "4"]) expect(github.pulls[0]?.body).not.toContain(`Phase ${id} `);
    github.ci(42, "SUCCESS");
    github.label(42, HOLD_LABEL);
    const held = await here.tick();
    expect(held).toContain("PR #42 covers phases 1, 2, 5. Waiting for the review");
    expect(await here.wait()).toBe("heartbeat");
    expect(launched).toEqual([]);
    // Held for a person: the worker that holds it may not merge, one that carries the approval may.
    expect(() => codexRoute(sitter, "pr", "merge", "42")).toThrow();
    github.review(42, "APPROVED");
    expect(await here.wait()).toBe("PR #42 review changed");
    expect(await here.tick()).toContain("it was approved");
    expect(codexRoute("babysit mixed default", "pr", "merge", "42")).toEqual(["pr", "merge", "42"]);
    expect(await crew.merge(tree)).toContain("Merged: #42");

    const merged = await here.tick();
    expect(merged).toContain("PR #42 merged phases 1, 2, 5");
    expect(merged).toContain("Release check: mixed 5a can be verified now");
    expect(crew.release()).toBeUndefined();
    expect(launched.length).toBeGreaterThan(0);
    for (const id of ["4", "5a"]) expect(launched).not.toContain(id);
    expect(phaseDocDone(work.phase("5a"))).toBeFalse();
    expect(work.phase("4").tasks.map(({ done }) => done)).toEqual([true, false, false, false]);
    expect(["0", "14", "1", "5"].map((id) => work.phase(id).merges?.map(({ number }) => number))).toEqual([[40], [39], [42], [42]]);
    expect(["pr40", "S"].map((group) => crew.pr(group).number)).toEqual([40, 39]);
    expect([...OPEN, "0", "1", "2"].filter((id) => work.phase(id).deployed)).toEqual([]);

    await work.takeIn("C");
    for (const task of ["3.2", "3.3"]) await work.build("C", task);
    await crew.finish("C", "3.4");
    here.run();
    expect(await here.release()).toContain("one PR for phase 3");
    expect(await crew.open(crew.treeOn(crew.pr().branch))).toContain("PR: #43 opened ready");
    github.squash(43);
    expect(await here.tick()).toContain("PR #43 merged phase 3");
    expect(work.phase("3").merges).toMatchObject([{ number: 43, tasks: ["3.1", "3.2", "3.3", "3.4"] }]);
  }, LONG);
});
