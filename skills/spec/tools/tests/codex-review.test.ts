import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { personaBindings } from "../runtime/codex/personas";
import { PERSONAS, REVIEWERS } from "../runtime/package/contents";
import { createTree, type Tree } from "./tree";

const root = realpathSync(join(import.meta.dir, "../../../.."));
let tree: Tree;
let project: string;

beforeEach(() => {
  tree = createTree();
  project = realpathSync(tree.root);
});
afterEach(() => tree.cleanup());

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

