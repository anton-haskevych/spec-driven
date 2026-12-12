import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { contextPack } from "../commands/context";
import { reviewCheckout } from "../runtime/codex/review-commit";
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

test("review receipts preserve missing results without accepting fabricated roles, duplicate credit or mismatched files", () => {
  const pickup: Pickup = {
    schema: 2, mode: "review", outgoing: "author", successor: "reviewer", orientation: "first", spec: "checkout",
    cwd: project, original: "/original", head, root, revision: "candidate",
  };
  const commit = "b".repeat(40);
  const id = "c".repeat(40);
  const evidence = `---\ndate: 2026-12-11\nslug: checkout\nagents: [principal-engineer]\n---\nOnly one lens responded.\n`;
  const verify = (text: string, date = "2026-12-11") => {
    const diff = `:000000 100644 ${"0".repeat(40)} ${id} A\0docs/specs/checkout/reviews/${date}-checkout.md\0`;
    return reviewCheckout(pickup, stubRunner([
      [["git", "rev-parse"], { stdout: commit }],
      [["git", "--no-optional-locks", "status"], {}],
      [["git", "rev-list"], { stdout: commit + " " + head }],
      [["git", "diff"], { stdout: diff }],
      [["git", "cat-file", "blob", id], { stdout: text }],
    ]), commit).ok;
  };
  expect(verify(evidence)).toBe(true);
  expect(verify(evidence, "2026-12-12")).toBe(false);
  expect(verify(evidence.replace("2026-12-11", "2026-11-31"), "2026-11-31")).toBe(false);
  expect(verify(evidence.replace("checkout", "other"))).toBe(false);
  expect(verify(evidence.replace("principal-engineer", "debugger"))).toBe(false);
  expect(verify(evidence.replace("principal-engineer", "principal-engineer, principal-engineer"))).toBe(false);
  expect(verify(evidence.replace("Only one lens responded.", " "))).toBe(false);
});
