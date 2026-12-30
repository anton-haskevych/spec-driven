import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SpecFolder } from "../core/spec-folders";
import { specStateFrom, type PhaseState } from "../core/spec-state";
import { cloudHost } from "../runtime/claude/cloud-host";
import { codexCloudHost } from "../runtime/codex/cloud-host";
import { forbiddenCloud } from "./crew-fake-deps";
import { cloudBrief, type CloudAssignment } from "../crew/cloud-brief";
import { ON_BOARD } from "../phases/template";
import { joinedSpecState } from "../plan/state-source";
import { phaseState } from "./factories";
import { phaseDoc, specDoc } from "./record-factories";
import { createTree, type Tree } from "./tree";

const skillFile = (name: string) => readFileSync(join(import.meta.dir, "../..", name), "utf8");

let tree: Tree | undefined;
afterEach(() => tree?.cleanup());

const GATES = `## quick\n- [ ] Run the quick tests\n\n## after-main\n- [ ] Renumber the migrations\n\n## setup\n- [ ] Install the packages\n\n## nightly\n- [ ] Run everything\n`;
const SETTINGS = "---\ngates:\n  per-commit: quick\n  after-merge-main: after-main\n  bootstrap: setup\n---\n";
const INDEX = `## Gotchas\n- \`gotcha-slots.md\` — [phase 2] — slots start at one\n- \`gotcha-mail.md\` — [phase 5] — mail is queued\n`;
const LESSON = "---\nkind: gotcha\npaths: [src/**]\n---\n\n# Dates are strings here\n";
const prose = `**Goal:** hosts can be away.\n\n- \`src/slots.ts\`\n\n${ON_BOARD}\n`;
const phase = phaseState({ id: "2", name: "Host slots", pointer: "phases/phase-2.md", entry: prose, gate: "design",
  liveTasks: { record: "specs/tags/phases/2.json", prose, lines: ["- [x] 2.1 Gate: design agreed", "- [ ] 2.2 Skip days away", "- [ ] 2.3 Show the reason"] } });
const assignment: CloudAssignment = { branch: "cloud/tags-2-1a2b3c4d", phaseBranch: "feat/tags-pr-a", sharedBranch: "feat/tags", notes: ["Anton: keep the old colours"], instructions: ["i7 · for tags 2", "   \"no weekends\""] };

function briefFor(chosen: PhaseState = phase, settings = SETTINGS, provider = forbiddenCloud.instructions, more: Partial<CloudAssignment> = {}) {
  tree?.cleanup();
  tree = createTree("cloud-brief-");
  tree.write("docs/specs/_playbook/gates.md", GATES);
  tree.write("docs/specs/_playbook/settings.md", settings);
  tree.write("docs/specs/_ledger/gotcha-dates.md", LESSON);
  const spec: SpecFolder = tree.spec("tags", { "ledger/INDEX.md": INDEX, "design.md": "# Design\n" });
  const inFlight = [{ file: "in-flight/phase-2.md", text: 'Asked "Show closed days?" Anton answered: "Yes, greyed out."' }];
  return cloudBrief(tree.root, { provider, state: { spec, hasProgress: true, phases: [chosen], inFlight }, phase: chosen, assignment: { ...assignment, ...more } });
}

function textFor(...args: Parameters<typeof briefFor>): string {
  const brief = briefFor(...args);
  if (!brief.ok) throw new Error(brief.reason);
  return brief.value;
}

test("the brief holds everything a worker needs that only reads its checkout", () => {
  const brief = textFor();
  for (const part of [
    "git switch -c cloud/tags-2-1a2b3c4d --track origin/cloud/tags-2-1a2b3c4d", "git push origin HEAD:refs/heads/cloud/tags-2-1a2b3c4d",
    "git merge --no-ff origin/feat/tags\n", "git merge --no-ff origin/feat/tags-pr-a\n",
    "- [ ] 2.2 Skip days away", "- [ ] 2.3 Show the reason", "hosts can be away",
    "Yes, greyed out.", "keep the old colours", "## What counts for this phase\n\ni7 · for tags 2\n   \"no weekends\"\n\nFollow them.", "slots start at one", "Dates are strings here",
    "Install the packages", "Run the quick tests", "Renumber the migrations", "docs/specs/tags/design.md", "Conditions are in `docs/specs/_playbook/gates.md`",
    "$CLAUDE_CODE_REMOTE_SESSION_ID", "Co-Authored-By: Claude", skillFile("cloud-worker.md").trim(), skillFile("cloud-worker-code.md").trim(), skillFile("principles.md").trim(),
  ]) expect(brief).toContain(part);
  for (const foreign of ["mail is queued", "Run everything", "docs/specs/tags/technical.md", tree?.root ?? "", "lessons recall"]) expect(brief).not.toContain(foreign);
});

const PROVIDERS = {
  claude: [cloudHost({} as Parameters<typeof cloudHost>[0]).instructions, "Co-Authored-By: Claude", "$CLAUDE_CODE_REMOTE"],
  codex: [codexCloudHost().instructions, "Co-Authored-By: Codex", "assigned Codex Cloud environment"],
} as const;

test.each(Object.entries(PROVIDERS))("on %s the brief alone says how to plan, build and review, and leaves the board and the PR to the overseer", (name, [instructions, ...own]) => {
  const brief = textFor(phase, SETTINGS, instructions);
  const steps = [...own.slice(1), "## Start", "Trace the code first", "Check the plan yourself", "Have the plan challenged", "One behavior at a time", "## Before you say \"done\"", "Have the result reviewed",
    "# Your assignment", "git switch -c cloud/tags-2-1a2b3c4d", "- [ ] 2.2 Skip days away", "Run the quick tests"];
  const places = steps.map((step) => brief.indexOf(step));
  expect(places).not.toContain(-1);
  expect(places).toEqual(places.toSorted((a, b) => a - b));
  expect(brief).toContain(own[0]);
  for (const other of Object.entries(PROVIDERS)) if (other[0] !== name) expect(brief).not.toContain(other[1][0]);
  // It can only push its branch. These belong to the overseer's computer.
  expect(brief).not.toMatch(/phase (tick|task|add|move)\b|claim take|pr open|pr merge|launch babysit|installed (skills|plugin)|phase-preflight|persona-council/);
  expect(brief).toContain("The board, its boxes and `progress.md` are the overseer's");
});

test("a worker without code is told to look, note and show, and nothing about building", () => {
  const BUILDING = ["Build phase", "Spec-Task: ", "Trace the code first", "Have the result reviewed", "# Engineering Principles", "git merge --no-ff origin/feat/tags\n", "Run the quick tests", "merge checks"];
  const SHOWING = ["## Work without code", "Spec-Evidence: ", "Look whether it already happened", "Install the packages"], BEFORE = "Somebody worked on this phase before you";
  const check: PhaseState = { ...phase, code: false, work: "check" }, prepared = { base: "a".repeat(40), begunBefore: true };
  const told = textFor(check, SETTINGS, undefined, prepared), built = textFor(phase, SETTINGS, undefined, prepared);
  for (const part of [...SHOWING, BEFORE]) expect(told).toContain(part);
  for (const part of BUILDING) expect([told.includes(part), built.includes(part)], part).toEqual([false, true]);
  for (const part of ["Spec-Evidence", "## Work without code", BEFORE]) expect(built).not.toContain(part);
  expect(textFor(check)).not.toContain(BEFORE);
});

test.each(["cloud-worker.md", "cloud-worker-code.md", "cloud-worker-without-code.md", "principles.md"])("%s points at nothing the machine may lack", (name) => {
  expect(skillFile(name)).not.toMatch(/§|\]\(|CLAUDE_SKILL_DIR|execute\.md|handoff\.md|SKILL\.md/);
});

test("only a gate kind that the project passes by itself lets a worker go on without asking", () => {
  const passed = "This project passes design gates by itself";
  const waiting = { ...phase, liveTasks: { record: "r", prose, lines: ["- [ ] 2.1 Gate: design agreed", "- [ ] 2.2 Skip days away"] } };
  const settings = (kind: string) => `---\ncrew:\n  self-approve: [${kind}]\n---\n`;
  expect(textFor(waiting, settings("design"))).toContain(passed);
  expect(textFor(waiting)).not.toContain(passed);
  expect(textFor(waiting, settings("outward"))).not.toContain(passed);
  expect(textFor(phase, settings("design")), "given already").not.toContain(passed);
});

test("without a gate for commits the worker runs the tests its change affects", () => {
  expect(textFor(phase, "---\npr:\n  draft: false\n---\n")).toContain("the tests your change affects");
});

test.each<[string, PhaseState, string]>([
  ["a plan in files, whose tasks have no ids", { ...phase, liveTasks: undefined }, "is not on the board"],
  ["a phase without tasks", { ...phase, liveTasks: { record: "r", prose, lines: [] } }, "can't be read"],
  ["a phase that is done", { ...phase, done: true }, "nothing left to do"],
])("%s gets no brief", (_, chosen, reason) => {
  expect(briefFor(chosen)).toEqual({ ok: false, reason: expect.stringContaining(reason) });
});

test("a phase whose file says cloud: false gets no brief, whether its plan is in files or on the board", () => {
  const files: Record<string, string> = { "progress.md": "- [ ] Phase 2 — Go live → `phases/phase-2.md`\n", "phases/phase-2.md": `---\ncloud: false\n---\n\n${prose}` };
  const read = (path: string) => files[path], spec = { name: "tags", dir: "/tags" };
  const inFiles = specStateFrom(spec, read).phases[0], onBoard = joinedSpecState(spec, read, { spec: specDoc({ name: "tags" }), phases: [phaseDoc({ id: "2", file: "phases/phase-2.md" })] }).phases[0]!;
  expect([inFiles?.cloud, onBoard.cloud, phase.cloud]).toEqual([false, false, undefined]);
  expect(briefFor(onBoard)).toEqual({ ok: false, reason: "its file says cloud: false" });
});
