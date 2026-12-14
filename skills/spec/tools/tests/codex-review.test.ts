import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { contextPack } from "../commands/context";
import { reviewCheckout } from "../runtime/codex/review-commit";
import { reviewEvidence } from "../runtime/codex/review-evidence";
import { reviewFixture } from "./codex-review-fixture";
import type { Pickup } from "../runtime/codex/pickup-state";
import { stubRunner } from "./stub-runner";
import { parseInvocation } from "../runtime/codex/invocation";
import { personaBindings, PERSONAS, REVIEWERS } from "../runtime/codex/personas";
import { pilotAllows, pilotCommandRefusal, type LocalPilot } from "../runtime/workflow-capabilities";
import { contextDeps, createContextFixture } from "./context-fixture";
import { createTree, type Tree } from "./tree";

const root = realpathSync(join(import.meta.dir, "../../../.."));
const workflow: LocalPilot = { kind: "local-pilot", mode: "review", spec: "checkout" };
const head = "a".repeat(40);
let tree: Tree;
let project: string;

beforeEach(() => {
  tree = createTree();
  project = realpathSync(tree.root);
});
afterEach(() => tree.cleanup());

test("the native review alias binds one request and commit, never an implicit second action", () => {
  const args = ["--skill", join(root, "skills/spec-review/SKILL.md"), "--request", "checkout", "--legacy-project", project, "--revision", "fixture"];
  const parse = (...tail: string[]) => parseInvocation([...args, ...tail], root, () => true);
  expect(parse("--continue-at", head)).toMatchObject({ request: { mode: "review", name: "checkout" }, continueAt: head });
  expect(parse("--reviewed-at", head)).toMatchObject({ reviewedAt: head });
  for (const extra of [["--confirmed"], ["--continue-at", head], ["--", "doctor", "checkout"]]) {
    expect(() => parse("--reviewed-at", head, ...extra)).toThrow();
  }
  expect(() => parse("--reviewed-at", "HEAD")).toThrow();
});

test("packaged entry refuses live review before daemon discovery, including the alias and explicit pickup", () => {
  const entry = join(root, "skills/spec/tools/codex.ts");
  for (const args of [["--request", "review checkout"], ["--request", "review checkout", "--continue-at", head],
    ["--skill", join(root, "skills/spec-review/SKILL.md"), "--request", "checkout", "--reviewed-at", head]]) {
    const child = Bun.spawnSync([process.execPath, entry, "--legacy-project", project, "--revision", "fixture", ...args], { cwd: project });
    expect(child.exitCode).toBe(1);
    expect(child.stdout.toString()).toContain("independent review disabled pending installed delegation checks");
  }
});

test("review permits only scoped checks and a local commit", () => {
  for (const step of ["review", "commit"]) expect(pilotAllows(workflow, step)).toBe(true);
  for (const step of ["planning", "progress", "implement", "launch", "hooks", "publication"]) expect(pilotAllows(workflow, step)).toBe(false);
  for (const args of [["context", "review", "checkout"], ["graph", "checkout"], ["doctor", "checkout"], ["playbooks", "checkout"],
    ["lessons", "recall", "src/file.ts"], ["lessons", "candidates", "checkout"]]) expect(pilotCommandRefusal(args, workflow)).toBeUndefined();
  for (const args of [["context", "execute", "checkout", "2"], ["context", "review", "other"], ["context", "review", "checkout", "2"],
    ["phase", "tick", "checkout", "1", "#1"], ["phase", "add", "checkout"], ["claim"], ["lessons", "add", "a.md", "checkout"],
    ["list", "table", "checkout"], ["launch", "review", "checkout"], ["push"], ["join"], ["publish-docs"], ["board"], ["sync-main"]]) {
    expect(pilotCommandRefusal(args, workflow)).toContain("local-pilot");
  }
});

test("only native whole-spec review receives the table and first open entry", async () => {
  const fixture = createContextFixture();
  try {
    const request = { mode: "review", name: "checkout" };
    const pack = await contextPack(fixture.project, request, contextDeps({ workflow }));
    expect(pack).toContain("First open phase: phases/phase-2.md");
    expect(pack).toContain("1 — Harness");
    expect(pack).toContain("2 — Aggregate");
    expect(await contextPack(fixture.project, request, contextDeps())).toBe("");
    expect(await contextPack(fixture.project, { ...request, hint: "2" }, contextDeps({ workflow }))).toBe("");
    fixture.write("phases/phase-1.md", "");
    expect(await contextPack(fixture.project, request, contextDeps({ workflow }))).toBe("");
  } finally { fixture.cleanup(); }
});

test("seven canonical personas, five ordered review lenses and explicit gaps", () => {
  const all = personaBindings(project, root, false);
  const panel = personaBindings(project, root, true);
  if (!all.ok || !panel.ok) throw Error("missing canonical asset");
  expect(PERSONAS.length).toBe(7);
  for (const role of PERSONAS) expect(all.value).toContain(join(root, "agents", role + ".md"));
  expect(REVIEWERS.length).toBe(5);
  for (const role of REVIEWERS) expect(panel.value.indexOf(role)).toBeGreaterThan(panel.value.indexOf("council first"));
  expect(panel.value).toContain("missing result");
  expect(panel.value).not.toContain("debugger");
});

test("project instructions precede bundled Markdown without applying model or permission overrides", () => {
  const role = "integration-architect";
  const md = `.claude/agents/${role}.md`;
  const native = `.codex/agents/${role}.toml`;
  tree.write(md, "Inspect project edges.");
  expect(personaBindings(project, root, true)).toMatchObject({ ok: true, value: expect.stringContaining(md) });
  tree.write(native, 'model = "other-model"\ndeveloper_instructions = "Verify the ledger."');
  const selected = personaBindings(project, root, true);
  if (!selected.ok) throw Error(selected.reason);
  expect(selected.value).toContain(native);
  expect(selected.value).not.toContain(md);
  expect(selected.value).not.toContain("other-model");
  tree.write(native, 'name = "another"\ndeveloper_instructions = "Wrong role"');
  expect(personaBindings(project, root, true).ok).toBe(false);
  tree.write(native, "bad toml");
  expect(personaBindings(project, root, true).ok).toBe(false);
});

test("a linked project override cannot silently fall through to the package", () => {
  tree.write(".claude/agents/prior-art-reviewer.md", "Read the code");
  symlinkSync(join(root, "agents/principal-engineer.md"), join(project, ".claude/agents/principal-engineer.md"));
  expect(personaBindings(project, root, true)).toMatchObject({ ok: false, reason: expect.stringContaining("principal-engineer") });
});

function verify(text: string, date = "2026-12-11") {
  const pickup: Pickup = {
    schema: 2, mode: "review", outgoing: "author", successor: "reviewer", orientation: "first", spec: "checkout",
    cwd: project, original: "/original", head, root, revision: "candidate", idleChildren: ["author-recon"],
  };
  const commit = "b".repeat(40);
  const id = "c".repeat(40);
  const diff = `:000000 100644 ${"0".repeat(40)} ${id} A\0docs/specs/checkout/reviews/${date}-checkout.md\0`;
  return reviewCheckout(pickup, stubRunner([
    [["git", "rev-parse"], { stdout: commit }],
    [["git", "--no-optional-locks", "status"], {}],
    [["git", "--no-optional-locks", "ls-files"], { stdout: "H docs/specs/checkout/CLAUDE.md\0" }],
    [["git", "rev-list"], { stdout: commit + " " + head }],
    [["git", "diff"], { stdout: diff }],
    [["git", "cat-file", "blob", id], { stdout: text }],
  ]), commit).ok;
}

test("review receipts preserve missing results without accepting fabricated roles, duplicate credit or mismatched files", () => {
  tree.write(".claude/agents/integration-architect.md", "Trace checkout totals.");
  const evidence = reviewFixture();
  expect(verify(evidence)).toBe(true);
  expect(verify(evidence, "2026-12-12")).toBe(false);
  expect(verify(evidence.replace("2026-12-11", "2026-11-31"), "2026-11-31")).toBe(false);
  expect(verify(evidence.replace("checkout", "other"))).toBe(false);
  expect(verify(evidence.replace("principal-engineer", "debugger"))).toBe(false);
  for (const participant of ["author", "reviewer", "author-recon", "a\u0007", "a b"]) {
    expect(verify(evidence.replace("| a | sound", `| ${participant} | sound`))).toBe(false);
  }
  expect(verify(evidence.replace("principal-engineer", "principal-engineer, principal-engineer"))).toBe(false);
  expect(verify(evidence.replace("No findings from the responding seats.", " "))).toBe(false);
});

test.each(["-", "agents/debugger.md", "/other/agents/principal-engineer.md"])("a false selected path %s blocks the receipt", (path) => {
  tree.write(".claude/agents/integration-architect.md", "Trace checkout totals.");
  expect(verify(reviewFixture().replace("agents/principal-engineer.md", path))).toBe(false);
});

test("the receipt honors the selected native override even for a failed seat", () => {
  const md = ".claude/agents/integration-architect.md";
  const native = ".codex/agents/integration-architect.toml";
  tree.write(md, "Trace checkout totals.");
  tree.write(native, 'developer_instructions = "Trace checkout totals."');
  expect(verify(reviewFixture())).toBe(false);
  expect(verify(reviewFixture().replace(md, native))).toBe(true);
  expect(verify(reviewFixture().replace(md, join(project, native)))).toBe(true);
  tree.write(native, "bad toml");
  expect(verify(reviewFixture().replace(md, native))).toBe(false);
});

test("markup cannot change the declared project override into the selected path", () => {
  tree.write(".claude/agents/integration-architect.md", "Trace checkout totals.");
  const receipt = reviewFixture();
  expect(verify(receipt.replace(".claude/", "<strong>.codex/</strong>.claude/"))).toBe(false);
  expect(verify(receipt.replace("agents/principal", "<span>.claude/</span>agents/principal"))).toBe(false);
});

const valid = (text: string) => reviewEvidence("reviews/2026-12-11-checkout.md", text, (role, path) =>
  path === (role === "integration-architect" ? ".claude/" : "") + `agents/${role}.md`);

test.each(["<!-- answer pending -->", "<span> </span>", "<span hidden>pending</span>", "&nbsp;", "\u200b"])("invisible fork answer %s cannot count", (answer) => {
  expect(valid(reviewFixture({ forks: "- answered | Q | " + answer }))).toBe(false);
});

test("visible answers may contain comparisons and trailing comments", () => {
  expect(valid(reviewFixture({ forks: "- answered | Q | Keep x < 2 <!-- note -->" }))).toBe(true);
});

test("withdrawn evidence and unchecked verdicts or decisions cannot close a review", () => {
  const receipt = reviewFixture();
  expect(valid(receipt.replace(" | sound |", " | ~~sound~~ |"))).toBe(false);
  expect(valid(receipt.replace("- Specialist", "- [ ] Specialist"))).toBe(false);
  expect(valid(receipt.replaceAll("\n- Specialist", "\n\n- [ ] Specialist"))).toBe(false);
  expect(valid(receipt.replace("No findings from the responding seats.", "~~No findings.~~"))).toBe(false);
  expect(valid(receipt.replace("No findings from the responding seats.", "- [ ] Fix rounding."))).toBe(true);
  for (const forks of [
    "- answered | Round or truncate? | ~~Round~~",
    "- ~~answered | Round or truncate? | Round~~",
    "- [ ] answered | Round or truncate? | Round",
    "- answered | Prepay? | Yes\n\n- [ ] answered | Round or truncate? | Round",
  ]) expect(valid(reviewFixture({ forks }))).toBe(false);
});

test("partial coverage preserves each failed, missing, timed out and empty outcome without granting credit", () => {
  expect(valid(reviewFixture())).toBe(true);
  for (const role of REVIEWERS.slice(1)) {
    expect(valid(reviewFixture({ agents: ["principal-engineer", role] }))).toBe(false);
  }
  const silent = reviewFixture({ agents: [] });
  expect(valid(silent)).toBe(false);
  expect(valid(silent.replace("| sound |", "| empty |"))).toBe(true);
});

test("only the declared specialist verdict counts, without stripping conflicting text", () => {
  for (const verdict of ["sound <b>failed</b>", "sound ![missing](status.png)", "so~~failed~~und", "so\u200bund"]) {
    expect(valid(reviewFixture().replace("| sound |", `| ${verdict} |`))).toBe(false);
  }
});

test("quoted examples and nested checklist items cannot supply an independent verdict", () => {
  const receipt = reviewFixture();
  const reported = receipt.split("\n").find((line) => line.startsWith("- Specialist |"))!;
  for (const prefix of ["> - Specialist", "- [ ] Pending panel\n  - Specialist"]) {
    expect(valid(receipt.replace("- Specialist", prefix))).toBe(false);
  }
  const example = "\n```\n" + reported + "\n```\n\n";
  expect(valid(receipt.replace(reported, example + "> " + reported))).toBe(false);
  expect(valid(receipt.replace(reported, example + reported.replace("sound", "so~~failed~~und")))).toBe(false);
  expect(valid(receipt.replace(reported, "<div>\0" + reported.slice(2) + "\0</div>\n\n"))).toBe(false);
  expect(valid(receipt.replace(reported, example + reported))).toBe(true);
});

test("the same native UUID cannot earn two specialist credits in different spellings", () => {
  const id = "019310ad-d1bc-76e2-bdf1-4a7e44bcb924";
  const receipt = reviewFixture({ agents: ["principal-engineer", "integration-architect"] })
    .replace("| a |", `| ${id} |`).replace("| failed |", "| rethink |");
  expect(valid(receipt)).toBe(true);
  for (const alias of [id.toUpperCase(), id.replaceAll("-", "")]) {
    expect(valid(receipt.replace("| b |", `| ${alias} |`))).toBe(false);
  }
});

test("coverage requires all five distinct assignments and explicit outcomes", () => {
  const partial = reviewFixture();
  const reported = partial.split("\n").find((line) => line.includes(" | principal-engineer |"))!;
  for (const invalid of [
    partial.replace(reported, ""), partial.replace(reported, reported + "\n" + reported),
    partial.replace("| b |", "| a |"), partial.replace("| a |", "| - |"),
    partial.replace("| failed |", "|  |"), partial.replace("| failed |", "| approved |"),
    partial.replace("spec-phase-at-review: 1 Total", ""), partial.replace("## Summary", "## Other"),
    partial.replace(reported, "\n```\n" + reported + "\n```"),
  ]) expect(valid(invalid)).toBe(false);
});

test("five separate verdicts are valid even when the specialists disagree", () => {
  const full = reviewFixture({ agents: [...REVIEWERS] }).replace("| failed |", "| rethink |")
    .replace("| empty |", "| fix-then-proceed |").replace("| timeout |", "| sound |").replace("| - | missing |", "| e | sound |");
  expect(valid(full)).toBe(true);
  expect(valid(full.replace("| e |", "| a |"))).toBe(false);
});

test("unanswered forks stay pending, including one hidden among answered forks", () => {
  const answered = "- answered | Round or truncate? | User chose round";
  for (const forks of ["", "- pending | X or Y? | No answer", "- answered | X or Y? | ", "User probably agrees.",
    answered + "\n- pending | X or Y? | Awaiting user", "- none\n\nAwaiting permission.", "- none\n" + answered]) {
    expect(valid(reviewFixture({ forks }))).toBe(false);
  }
  const forks = answered + "\n\n- delegated | A or B? | User said your call. Chose A to preserve ordering."
    + "\n\n- deferred | X or Y? | User explicitly left this open.";
  expect(valid(reviewFixture({ forks }))).toBe(true);
});
