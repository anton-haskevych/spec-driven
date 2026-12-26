import { afterAll, describe, expect, test } from "bun:test";
import { loadSpecStateFromFiles } from "../core/spec-state";
import { taskPhaseIssues } from "../doctor/task-phases";
import { renderPrGroups } from "../ready/render";
import { phaseEdges, phaseState } from "./factories";
import { createTree } from "./tree";

describe("a phase's code flag", () => {
  const tree = createTree("spec-task-");
  const spec = tree.spec("ballroom", {
    "progress.md": "## Phases\n- [ ] Phase 1 — Page → `phases/phase-1-page.md`\n- [ ] Phase 2 — Record → `phases/phase-2-record.md`\n",
    "phases/phase-1-page.md": "---\nneeds: []\n---\n- [ ] build\n",
    "phases/phase-2-record.md": "---\nneeds: []\ncode: false\n---\n- [ ] record\n",
  });
  afterAll(tree.cleanup);

  test("defaults to code and reads code: false as a task phase", () => {
    const phases = loadSpecStateFromFiles(spec).phases;
    expect(phases.map((phase) => phase.code)).toEqual([true, false]);
  });
});

describe("renderPrGroups", () => {
  test("leaves task phases out of the PR split and names them separately", () => {
    const state = {
      spec: { name: "ballroom", dir: "/specs/ballroom" },
      hasProgress: true,
      phases: [
        phaseState({ id: "1", edges: phaseEdges({ pr: "A" }) }),
        phaseState({ id: "2", code: false }),
        phaseState({ id: "3", done: true, code: false }),
      ],
    };
    expect(renderPrGroups(state)).toBe("PR A: phases 1\nTask phases (no PR): 2, 3 ✓");
  });
});

describe("taskPhaseIssues", () => {
  const spec = { name: "ballroom", dir: "/specs/ballroom" };
  const check = (phase: Parameters<typeof phaseState>[0]) =>
    taskPhaseIssues({ spec, hasProgress: true, phases: [phaseState({ pointer: "phases/p.md", ...phase })] }).map(
      (issue) => `${issue.severity}: ${issue.problem}`,
    );

  test("a task phase with evidence on every ticked item is clean", () => {
    const entry = [
      "---",
      "code: false",
      "---",
      "- [x] Record the interview — 2026-09-24, Drive/Recordings/ballroom.mp4",
      "- [x] Publish the page — [live](https://crm.dance/ballroom)",
      "- [x] Post in the group — `channels/facebook.md`",
      "- [ ] Answer the Reddit threads",
    ].join("\n");
    expect(check({ code: false, name: "Publish and distribute", entry })).toEqual([]);
  });

  test("warns about a ticked task item with nothing to show for it", () => {
    const entry = "---\ncode: false\n---\n- [x] Record the interview\n";
    expect(check({ code: false, name: "Record", entry })).toEqual([
      'warning: ticked "Record the interview" without evidence; add a link, date or file after it',
    ]);
  });

  test("warns when a task phase is really verification or a PR step", () => {
    for (const name of ["Manual QA", "Verification", "Open PR", "Smoke testing"]) {
      expect(check({ code: false, name, entry: "---\ncode: false\n---\n" })).toEqual([
        `warning: task phase "${name}" looks like checking our own work; that belongs in pr-opening.md, not a phase. A check that only the release makes possible waits for it: needs-merged or needs-deployed`,
      ]);
    }
  });

  test("a check only the release makes possible is a real phase", () => {
    for (const edges of [phaseEdges({ needsDeployed: ["11"] }), phaseEdges({ needsMerged: ["11"] })]) {
      expect(check({ code: false, name: "Verify the deployed reader", edges, entry: "---\ncode: false\n---\n" })).toEqual([]);
    }
  });

  test("warns about a pr group on a task phase, and rejects a code value that is not true or false", () => {
    expect(check({ code: false, name: "Record", edges: phaseEdges({ pr: "A" }), entry: "---\ncode: false\npr: A\n---\n" })).toEqual([
      "warning: task phase has pr: A, but task phases open no PR; drop the field",
    ]);
    expect(check({ name: "Build", entry: "---\ncode: no\n---\n" })).toEqual(['error: code must be true or false, not "no"']);
  });

  test("ignores code phases", () => {
    expect(check({ name: "Manual QA", entry: "- [x] untested claim\n" })).toEqual([]);
  });
});

test("doctor names the exact legacy wait without guessing a known kind from its title", () => {
  const phases = [
    phaseState({ id: "1", work: "setup", code: false, name: "Manual QA" }),
    phaseState({ id: "2", work: "design", code: false, edges: phaseEdges({ needs: ["1"] }) }),
    phaseState({ id: "3", edges: phaseEdges({ needsDeployed: ["1"] }) }),
  ];
  const issues = taskPhaseIssues({ spec: { name: "site", dir: "/site" }, phases, hasProgress: true });
  expect(issues.map(i => [i.severity, i.problem])).toEqual([
    ["warning", expect.stringContaining("phase 2 waits for 1 (setup)")],
    ["warning", expect.stringContaining("phase 3 waits for a release of 1 (setup)")],
  ]);
});

test("doctor warns only about checks without a waiting phase, including external consumers", () => {
  const phases = [phaseState({ id: "1", work: "check", code: false }), phaseState({ id: "2", work: "check", code: false })];
  const state = { spec: { name: "site", dir: "/site" }, phases, hasProgress: true };
  const graph = new Map([["client", [{ id: "1", code: true, needs: ["site#2"] }]]]);
  expect(taskPhaseIssues(state, undefined, graph)).toEqual([
    expect.objectContaining({ severity: "warning", problem: expect.stringContaining("phase 1 is a check") }),
  ]);
});
