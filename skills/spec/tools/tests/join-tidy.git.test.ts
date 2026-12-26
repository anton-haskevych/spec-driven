import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { joinCommand, type JoinDeps } from "../commands/join";
import { fakeChanges, fakeRecord, fakeRecordReadPort, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { BOARD_LAYOUT, META_PATH, RECORD_LAYOUT } from "../record/layout";
import { ON_BOARD } from "../phases/template";
import { manualReadLine } from "../plan/banner";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { specFiles, SPEC, type PhaseSpec } from "./join-fixtures";

const SPEC_DIR = `docs/specs/${SPEC}`;
const PHASES: PhaseSpec[] = [
  { id: "1", done: true, tasks: [["One", true]] },
  { id: "2", edges: "needs: [1]\npr: B", tasks: ["Alpha", "Beta"] },
];
const NOW = new Date("2026-11-12T12:00:00Z");

function writeSpec(copy: WorkingCopy): void {
  copy.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\n---\n");
  copy.write(`${SPEC_DIR}/CLAUDE.md`, "---\nstatus: active\n---\n# Spec\n");
  for (const [path, text] of specFiles(PHASES)) copy.write(`${SPEC_DIR}/${path}`, text);
}

describe("spec.ts join --tidy (real git)", () => {
  let repo: TestRepo;
  let deps: JoinDeps;
  let record: ReturnType<typeof fakeRecord>;
  const tidy = () => joinCommand(repo.dir, [SPEC, "--tidy"], deps);
  const onMain = (path: string) => repo.git("--git-dir", repo.origin, "show", `main:${SPEC_DIR}/${path}`);
  const mainLog = () => repo.git("--git-dir", repo.origin, "log", "--format=%s", "main").split("\n");

  beforeEach(() => {
    repo = repoWithOrigin("spec-tidy-");
    writeSpec(repo);
    repo.commitAll("spec");
    repo.git("push", "-q", "origin", "main");
    record = fakeRecord();
    seedRecord(record, {
      [META_PATH]: { layout: BOARD_LAYOUT },
      ...joinedDocs(SPEC, [
        phaseDoc({ tasks: [task({ text: "One", done: true, evidence: "abc1234" })] }),
        phaseDoc({ id: "2", needs: ["1"], pr: "B", tasks: [
          task({ id: "2.1", text: "Alpha", done: true, evidence: "new board tick" }), task({ id: "2.2", text: "Beta" }),
        ] }),
      ], { layout: RECORD_LAYOUT, joinedFrom: repo.git("rev-parse", "HEAD") }),
    });
    deps = { runner: isolatedRunner, asyncRunner: isolatedAsyncRunner, now: () => NOW,
      seams: { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record), changes: fakeChanges(record) }) } };
  });

  afterEach(() => repo.cleanup());

  test.each([
    ["PR group", "pr: B", "pr: C"],
    ["deployment wait", "needs: [1]", "needs-deployed: [1]"],
    ["condition", "Alpha", "Alpha\n  Only after staff approve"],
    ["new evidence", "[ ] Alpha", "[x] Alpha — https://example.com/review"],
    ["duplicate", "Beta", "Beta\n- [ ] Beta"],
  ])("a late %s leaves the entire plan intact", async (_, before, after) => {
    const path = "phases/phase-2.md";
    repo.write(SPEC_DIR + "/" + path, onMain(path).replace(before, after) + "\n");
    repo.commitAll("late edit");
    repo.git("push", "-q", "origin", "main");
    const tips = () => [repo.git("ls-remote", "origin", "main"), record.tip];
    const original = tips();
    const said = await tidy();
    expect(tips()).toEqual(original);
    expect(said).toContain(path);
  });

  test("matching words cannot stand in for a transferred task id", async () => {
    repo.write(SPEC_DIR + "/revision.json", JSON.stringify({ version: 2, phases: [
      phaseDoc({ tasks: [task({ id: "4.1", text: "One" })] }),
    ] }));
    repo.commitAll("revised before join");
    repo.git("push", "-q", "origin", "main");
    seedRecord(record, {
      [META_PATH]: { layout: BOARD_LAYOUT },
      ...joinedDocs(SPEC, [
        phaseDoc({ tasks: [task({ text: "One", done: true })] }),
        phaseDoc({ id: "2", needs: ["1"], pr: "B", tasks: [task({ id: "2.1", text: "Alpha" }), task({ id: "2.2", text: "Beta" })] }),
      ], { layout: RECORD_LAYOUT, joinedFrom: repo.git("rev-parse", "HEAD"), planVersion: 2 }),
    });
    const before = repo.git("ls-remote", "origin", "main");
    const said = await tidy();
    expect(repo.git("ls-remote", "origin", "main")).toBe(before);
    expect(said).toContain("4.1");
  });

  test("a later board phase cannot authorize deleting boxes outside the joined snapshot", async () => {
    const path = "phases/phase-3.md";
    const head = repo.git("rev-parse", "HEAD");
    seedRecord(record, {
      [META_PATH]: { layout: BOARD_LAYOUT },
      ...joinedDocs(SPEC, [
        phaseDoc({ tasks: [task({ text: "One", done: true })] }),
        phaseDoc({ id: "2", needs: ["1"], pr: "B", tasks: [task({ id: "2.1", text: "Alpha" }), task({ id: "2.2", text: "Beta" })] }),
        phaseDoc({ id: "3" }),
      ], { layout: RECORD_LAYOUT, joinedFrom: head }),
    });
    repo.write(SPEC_DIR + "/" + path, "# New phase\n\n- [ ] Keep the unpublished work\n");
    repo.commitAll("more work");
    repo.git("push", "-q", "origin", "main");
    const before = repo.git("ls-remote", "origin", "main");
    const said = await tidy();
    expect(repo.git("ls-remote", "origin", "main")).toBe(before);
    expect(said).toContain(path);
  });

  test("one commit on main leaves the stub and phase files without boxes or edges; the checkout is untouched", async () => {
    const head = repo.git("rev-parse", "HEAD");
    expect(await tidy()).toMatch(new RegExp(`^join: tidied ${SPEC} on main \\([0-9a-f]{7}\\): 3 files$`));
    expect(onMain("progress.md")).toBe(`# Progress\n\n> On the board since 2026-11-12. This list is frozen; the board is the source.\n${manualReadLine(SPEC)}`);
    expect(onMain("phases/phase-2.md")).not.toContain("needs:");
    expect(onMain("phases/phase-2.md")).not.toContain("- [ ]");
    expect(onMain("phases/phase-2.md")).toContain(ON_BOARD);
    expect(mainLog()[0]).toBe(`[board] ${SPEC}: the plan lives on the board`);
    expect(repo.git("rev-parse", "HEAD")).toBe(head);
    expect(repo.git("status", "--porcelain")).toBe("");

    expect(await tidy()).toBe(`join: ${SPEC} is already tidy`);
  });

  test("a worktree that changed a phase file holds that file only", async () => {
    const tree = repo.addWorktree("pr-b", "feat/pr-b");
    tree.write(`${SPEC_DIR}/phases/phase-2.md`, `${onMain("phases/phase-2.md")}\nMore prose.\n`);

    const output = await tidy();
    expect(output).toMatch(new RegExp(`^join: tidied ${SPEC} on main \\([0-9a-f]{7}\\): 2 files · left phases/phase-2.md \\(tree pr-b\\): run join ${SPEC} --tidy again once that work has merged$`));
    expect(onMain("phases/phase-2.md")).toContain("- [ ] Alpha");
    expect(onMain("phases/phase-1.md")).toContain(ON_BOARD);
  });

  test("a remote branch of the spec, pushed from another machine, holds the files it changed", async () => {
    const other = repo.clone("other");
    other.git("checkout", "-q", "-b", `feat/${SPEC}-pr-c`);
    other.write(`${SPEC_DIR}/phases/phase-1.md`, "# Phase 1 — changed elsewhere\n\n- [x] One\n");
    other.commitAll("work on the other machine");
    other.git("push", "-q", "origin", `feat/${SPEC}-pr-c`);

    expect(await tidy()).toContain(`left phases/phase-1.md (branch origin/feat/${SPEC}-pr-c)`);
    expect(onMain("phases/phase-1.md")).toContain("- [x] One");
    expect(onMain("progress.md")).toContain(manualReadLine(SPEC));
  });
});

