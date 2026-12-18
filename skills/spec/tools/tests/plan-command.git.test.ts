import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { JoinDeps } from "../commands/join";
import { planCommand } from "../commands/plan";
import { loadSpecStateFromFiles } from "../core/spec-state";
import { planJoin } from "../plan/join";
import { manualReadLine } from "../plan/banner";
import { RECORD_REF } from "../record/layout";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { managedPlanChecks } from "./managed-plan-remote";
import { withBoardPilot } from "./installed-board-pilot";
import { installedPlan } from "./installed-plan-cases";

const SETTINGS = "docs/specs/_playbook/settings.md";
const BOARD_ON = "---\ndocs: main\nboard:\n  record: on\n---\n";
const NOW = new Date("2026-11-12T12:00:00Z");
const DRAFT = {
  phases: [
    { id: "1", title: "Schema", outcome: "The schema exists.", file: "phases/phase-1-schema.md", needs: [], pr: "A", tasks: ["Write it", "Test it"] },
    { id: "2", title: "API", outcome: "Clients can call it.", file: "phases/phase-2-api.md", needs: ["1"], pr: "A", tasks: ["Route"] },
  ],
};

describe("spec.ts plan apply (real git)", () => {
  let repo: TestRepo;
  let draftFile: string;
  const deps: JoinDeps = { runner: isolatedRunner, asyncRunner: isolatedAsyncRunner, now: () => NOW };
  const apply = () => planCommand(repo.dir, ["apply", "beta", "--file", draftFile], deps);
  const onRecord = (path: string) => JSON.parse(repo.git("--git-dir", repo.origin, "show", `${RECORD_REF}:${path}`));

  beforeEach(() => {
    repo = repoWithOrigin("spec-plan-apply-");
    repo.write(SETTINGS, BOARD_ON);
    repo.commitAll("settings");
    repo.git("push", "-q", "origin", "main");
    repo.write("docs/specs/beta/CLAUDE.md", "---\nstatus: draft\n---\n# Beta\n");
    for (const phase of DRAFT.phases) repo.write(`docs/specs/beta/${phase.file}`, `# Phase ${phase.id}\n`);
    draftFile = join(repo.root, "draft.json");
    writeFileSync(draftFile, JSON.stringify(DRAFT));
  });

  afterEach(() => repo.cleanup());

  test("file-only moves preserve local identity, evidence and order after reload and a second edit", async () => {
    repo.write(SETTINGS, "---\ndocs: branch\nboard:\n  record: off\n---\n");
    repo.write("docs/specs/beta/progress.md", "## Phases\n- [ ] Phase 1 — First → `phases/one.md`\n- [ ] Phase 2 — Second → `phases/two.md`\n");
    repo.write("docs/specs/beta/phases/one.md", "---\nneeds: []\n---\n# One\n## Deliverables\n- [x] Prior — 2026-12-02\n- [ ] Move me\n");
    repo.write("docs/specs/beta/phases/two.md", "---\nneeds: []\n---\n# Two\n## Deliverables\n- [ ] Keep me\n");
    repo.commitAll("plan on files");
    repo.git("push", "-q", "origin", "main");
    const args = ["revise", "beta", "--file", draftFile];
    async function revise(draft: object) {
      writeFileSync(draftFile, JSON.stringify(draft));
      writeFileSync(draftFile, await planCommand(repo.dir, args, deps));
      expect(await planCommand(repo.dir, [...args, "--apply"], deps)).toContain("confirmed");
    }
    await revise({ changes: [{ moveRemainingTasks: { fromPhase: "1", toPhase: "2" } }], preferredOrder: [{ phases: ["2"] }] });
    await revise({ changes: [{ changeTask: { phase: "2", action: "edit", task: "1.2", text: "Moved" } }] });
    expect(repo.git("show", "HEAD:docs/specs/beta/phases/one.md")).toContain("Prior — 2026-12-02");
    const fresh = JSON.parse(await planCommand(repo.dir, ["show", "beta", "--phase", "2", "--json"], deps));
    expect(fresh).toMatchObject({ planVersion: 3, preferredOrder: [["2"]], phases: [{ tasks: [
      expect.objectContaining({ id: "2.1", text: "Keep me" }), expect.objectContaining({ id: "1.2", text: "Moved" }),
    ] }] });
    const state = loadSpecStateFromFiles({ name: "beta", dir: join(repo.dir, "docs/specs/beta") });
    const base = { state, tree: "main", head: repo.git("rev-parse", "HEAD") };
    const joined = planJoin({ spec: "beta", base, trees: [], onBase: () => true, joinedAt: NOW.toISOString() });
    expect(joined).toMatchObject({ spec: { preferredOrder: [["2"]] },
      phases: [expect.anything(), expect.objectContaining({ tasks: [expect.anything(), expect.objectContaining({ id: "1.2" })] })] });
  }, 60_000);

  test("a mixed transfer and guidance publish together and a fresh reader recovers a lost checkout update", async () => {
    expect(await apply()).toContain("is on the board");
    repo.write("docs/specs/source/CLAUDE.md", "# Source\n");
    repo.write("docs/specs/source/progress.md", "## Phases\n- [ ] Phase 1 — Collect → `phases/one.md`\n");
    repo.write("docs/specs/source/phases/one.md", "# Collect\n## Deliverables\n- [ ] Gate: Release\n- [ ] Verify\n- [ ] Host\n");
    repo.commitAll("fixture");
    repo.git("push", "-q", "origin", "main");
    const args = ["revise", "source", "--file", draftFile, "--also", "beta"];
    writeFileSync(draftFile, JSON.stringify({ changes: [
      { moveRemainingTasks: { fromPhase: "1", toSpec: "beta", toPhase: "1" } },
      { retirePhase: { phase: "1", replacedBy: "beta#1", reason: "Moved to beta" } },
      { addPhase: { fromSpec: "beta", title: "Deploy", tasks: ["Serve"] } },
    ] }));
    const preview = await planCommand(repo.dir, args, deps);
    expect(preview).toContain("Gate: Release");
    writeFileSync(draftFile, preview);
    const runner = { run: (argv: readonly string[], options?: Parameters<typeof isolatedRunner.run>[1]) =>
      argv.includes("merge") ? { code: 1, stderr: "interrupted", stdout: "" } : isolatedRunner.run(argv, options) };
    expect(await planCommand(repo.dir, [...args, "--apply"], { ...deps, runner })).toContain("checkout pending");
    const board = repo.git("--git-dir", repo.origin, "rev-parse", RECORD_REF);
    expect(await planCommand(repo.dir, [...args, "--apply"], deps)).toContain("confirmed");
    expect(repo.git("--git-dir", repo.origin, "rev-parse", RECORD_REF)).toBe(board);
    expect(onRecord("specs/beta/phases/1.json").tasks).toHaveLength(5);
    expect(await planCommand(repo.dir, ["show", "source"], deps)).toContain("retired");
    expect(await planCommand(repo.dir, ["show", "beta"], deps)).toContain("1.3 pending");
    expect(repo.git("show", "HEAD:docs/specs/beta/phases/phase-3-deploy.md")).toContain("Deploy");
  }, 60_000);

  test.each([false, true])("private plan creation pins new inputs and preserves a concurrent progress file (race %s)",
    race => withBoardPilot(repo, isolatedRunner, host => installedPlan(repo, host, {
      draft: JSON.stringify(DRAFT), race, runner: isolatedRunner,
    })), 210_000);

  test("writes the new spec's plan in one record commit and a stub progress.md in the tree", async () => {
    const answer = await apply();
    expect(answer).toContain("plan: beta is on the board (2 phases, 3 tasks) · progress.md written");
    expect(answer).toContain("Crew conditional");
    expect(onRecord("specs/beta/spec.json")).toMatchObject({ name: "beta", planVersion: 1, phases: ["1", "2"], joinedFrom: repo.git("rev-parse", "HEAD") });
    expect(onRecord("specs/beta/phases/1.json").tasks).toEqual([{ id: "1.1", text: "Write it", done: false }, { id: "1.2", text: "Test it", done: false }]);
    expect(repo.git("--git-dir", repo.origin, "log", "--format=%s", RECORD_REF)).toBe("record: plan beta");
    expect(readFileSync(join(repo.dir, "docs/specs/beta/progress.md"), "utf8")).toContain(manualReadLine("beta"));
    expect(await apply()).toBe("plan: refused, nothing written. beta already has progress.md pointing to the board. Check the existing plan before editing it.");
  });

  test("a progress file created during board publication is never overwritten", async () => {
    const progress = "docs/specs/beta/progress.md";
    const line = await planCommand(repo.dir, ["apply", "beta", "--file", draftFile], {
      ...deps, runner: { run(args, options) {
        const result = isolatedRunner.run(args, options);
        if (args[1] === "push" && result.code === 0) repo.write(progress, "Concurrent work");
        return result;
      } },
    });
    expect(line).toContain("landed on the board");
    expect(line).toContain("Preserve local edits");
    expect(readFileSync(join(repo.dir, progress), "utf8")).toBe("Concurrent work");
    expect(await apply()).toContain("with join beta");
    expect(repo.git("--git-dir", repo.origin, "log", "--format=%s", RECORD_REF)).toBe("record: plan beta");
  });

  test("refuses a draft with problems, missing phase files, or the board off, writing nothing", async () => {
    writeFileSync(draftFile, JSON.stringify({ phases: [{ ...DRAFT.phases[0], needs: ["7"] }] }));
    expect(await apply()).toBe("plan: refused, nothing written. The draft has problems: phase 1 needs 7, which is not a phase of beta.");
    writeFileSync(draftFile, JSON.stringify({ phases: [{ ...DRAFT.phases[0], file: "phases/phase-1-other.md" }] }));
    expect(await apply()).toBe("plan: refused, nothing written. Write the phase files first: phases/phase-1-other.md.");
    repo.write(SETTINGS, "---\ndocs: main\n---\n");
    repo.commitAll("board off");
    repo.git("push", "-q", "origin", "main");
    writeFileSync(draftFile, JSON.stringify(DRAFT));
    expect(await apply()).toBe(`plan: refused, nothing written. The board is off here: ${SETTINGS} on main doesn't say board.record: on.`);
    expect(repo.git("--git-dir", repo.origin, "for-each-ref", "refs/spec-board")).toBe("");
  });

  test("managed edits pin the joined plan, actor and writer generation", async () => {
    expect(await apply()).toContain("is on the board");
    await managedPlanChecks(repo, isolatedRunner);
  }, 30_000);

  test("usage", async () => {
    expect(await planCommand(repo.dir, ["apply", "beta"], deps)).toBe("usage: plan apply <spec> --file <draft.json>");
  });
});
