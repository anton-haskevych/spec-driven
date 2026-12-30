import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { rehearse } from "../../../../scripts/rehearse-plan-move";
import { joinCommand, type JoinDeps } from "../commands/join";
import { recordCommand, systemRecordDeps, type RecordDeps } from "../commands/record";
import { RECORD_REF } from "../record/layout";
import { afterRound } from "./after-round";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { specFiles, SPEC, type PhaseSpec } from "./join-fixtures";

const SPEC_DIR = `docs/specs/${SPEC}`;
const PHASES: PhaseSpec[] = [
  { id: "1", done: true, tasks: [["One", true]] },
  { id: "2", edges: "needs: [1]\npr: B", tasks: ["Alpha", "Beta"] },
];
const NOW = new Date("2026-11-12T12:00:00Z");

describe("spec.ts record export (real git)", () => {
  let repo: TestRepo;
  const joinDeps: JoinDeps = { runner: isolatedRunner, asyncRunner: isolatedAsyncRunner, now: () => NOW };
  const deps: RecordDeps = { ...systemRecordDeps(), runner: isolatedRunner, env: {}, now: () => NOW };
  const exportSpec = (...flags: string[]) => afterRound(repo.dir, recordCommand)(repo.dir, ["export", SPEC, ...flags], deps);
  const inTree = (path: string) => readFileSync(join(repo.dir, SPEC_DIR, path), "utf8");
  const recordPaths = () => repo.git("--git-dir", repo.origin, "ls-tree", "-r", "--name-only", RECORD_REF);

  beforeEach(async () => {
    repo = repoWithOrigin("spec-export-");
    repo.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\n---\n");
    repo.write(`${SPEC_DIR}/CLAUDE.md`, "---\nstatus: active\n---\n# Spec\n");
    for (const [path, text] of specFiles(PHASES)) repo.write(`${SPEC_DIR}/${path}`, text);
    repo.commitAll("spec");
    repo.git("push", "-q", "origin", "main");
    await joinCommand(repo.dir, [SPEC], joinDeps);
    await afterRound(repo.dir, joinCommand)(repo.dir, [SPEC, "--tidy"], joinDeps);
    repo.git("pull", "-q", "--no-rebase", "origin", "main");
  });

  afterEach(() => repo.cleanup());


  test("the local rehearsal leaves both refs alone and skips a published export", async () => {
    await exportSpec("--unjoin");
    repo.write("docs/specs/ready/CLAUDE.md", "---\nstatus: active\n---\n# Ready\n");
    for (const [path, text] of specFiles(PHASES)) repo.write("docs/specs/ready/" + path, text);
    repo.commitAll("file plans");
    const refs = repo.git("show-ref");
    const report = rehearse(repo.dir, repo.git("rev-parse", "HEAD"), repo.git("rev-parse", "refs/spec-board-remote/record"), NOW);
    expect(report.move).toEqual(["ready"]);
    expect(report.stay).toEqual([{ spec: SPEC, reason: "deliberately exported" }]);
    expect(repo.git("show-ref")).toBe(refs);
  });

  test("--unjoin writes the lists back into this tree and takes the spec off the record", async () => {
    expect(inTree("progress.md")).not.toContain("Phase 1");
    expect(await exportSpec("--unjoin")).toBe(`export: ${SPEC} written to files (2 phases, 3 tasks); off the board. Commit and publish these files: every tree reads them from now on`);
    expect(inTree("progress.md")).toContain("- [x] Phase 1 — P1 → `phases/phase-1.md`");
    expect(inTree("progress.md")).not.toContain("On the board");
    expect(inTree("phases/phase-2.md")).toContain("needs: [1]\npr: B");
    expect(inTree("phases/phase-2.md")).toContain("- [ ] Alpha\n- [ ] Beta");
    expect(recordPaths()).toContain("unjoined/" + SPEC + ".json");
    expect(inTree("progress.md")).toContain("Deliberately exported");
    expect(recordPaths()).not.toContain(`specs/${SPEC}/`);

    expect(await exportSpec()).toBe(`export: ${SPEC} is not on the board; its files already hold its plan`);
    repo.commitAll("back to files");
    repo.git("push", "-q", "origin", "main");
    expect(await joinCommand(repo.dir, [SPEC], joinDeps)).toStartWith(`join: ${SPEC} is on the board (2 phases, 3 tasks`);
    expect(recordPaths()).not.toContain("unjoined/");
    expect(repo.git("--git-dir", repo.origin, "show", "main:" + SPEC_DIR + "/progress.md")).not.toContain("Deliberately exported");
  });
});
