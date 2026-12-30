import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { runCodexCommand } from "../codex";
import { withInstructions } from "../runtime/codex/entry";
import { personaBindings, withCurrentReviewers } from "../runtime/personas";
import { PERSONAS, REVIEWERS } from "../runtime/package/contents";
import { crewDepsOn } from "./crew-fake-deps";
import { stubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const root = realpathSync(join(import.meta.dir, "../../../.."));
let tree: Tree;
let project: string;

beforeEach(() => {
  tree = createTree();
  project = realpathSync(tree.root);
});
afterEach(() => tree.cleanup());

test("review binds the five specialist files", () => {
  const all = personaBindings({ project, root, host: "codex" }, false);
  const panel = personaBindings({ project, root, host: "codex" }, true);
  if (!all.ok || !panel.ok) throw Error("missing canonical asset");
  expect(PERSONAS.length).toBe(7);
  for (const role of PERSONAS) expect(all.value).toContain(join(root, "agents", role + ".md"));
  const roles = ["principal-engineer", "integration-architect", "adversarial-tester", "code-quality-reviewer", "prior-art-reviewer"];
  expect(panel.value.split("\n").filter(line => line.startsWith("- "))).toEqual(
    roles.map(role => `- ${role} → ${join(root, "agents", role + ".md")}`));
});

test("project instructions precede bundled Markdown without applying model or permission overrides", () => {
  const role = "integration-architect";
  const md = `.claude/agents/${role}.md`;
  const native = `.codex/agents/${role}.toml`;
  tree.write(md, "Inspect project edges.");
  expect(personaBindings({ project, root, host: "codex" }, true)).toMatchObject({ ok: true, value: expect.stringContaining(md) });
  tree.write(native, 'model = "other-model"\ndeveloper_instructions = "Verify the ledger."');
  const selected = personaBindings({ project, root, host: "codex" }, true);
  if (!selected.ok) throw Error(selected.reason);
  expect(selected.value).toContain(native);
  expect(selected.value).not.toContain(md);
  expect(selected.value).not.toContain("other-model");
  tree.write(native, 'name = "another"\ndeveloper_instructions = "Wrong role"');
  expect(personaBindings({ project, root, host: "codex" }, true).ok).toBe(false);
  tree.write(native, "bad toml");
  expect(personaBindings({ project, root, host: "codex" }, true).ok).toBe(false);
});

test("a linked project override cannot silently fall through to the package", () => {
  tree.write(".claude/agents/prior-art-reviewer.md", "Read the code");
  symlinkSync(join(root, "agents/principal-engineer.md"), join(project, ".claude/agents/principal-engineer.md"));
  expect(personaBindings({ project, root, host: "codex" }, true)).toMatchObject({ ok: false, reason: expect.stringContaining("principal-engineer") });
});

test("one registration ends with the reviewers it brought in, or with the refusal", () => {
  const place = { project, root, host: "codex" } as const;
  const role = ".codex/agents/adversarial-tester.toml";
  const register = ["session", "register", "review", "alpha"];
  const after = () => withCurrentReviewers("main brought forward\nsession: review alpha registered", register, place);
  expect(after()).toContain(join(root, "agents/adversarial-tester.md"));
  tree.write(role, 'developer_instructions = "Break the till."');
  expect(after()).toContain(join(project, role));
  tree.write(role, "bad toml");
  const refused = after();
  expect(refused).toStartWith("main brought forward\nsession: review alpha registered\n\nStop before delegating, without registering again.");
  expect(refused).toContain("adversarial-tester");
  expect(refused).not.toContain("### Reviewers");
  for (const other of [["session", "register", "create", "alpha"], ["session", "end"], ["plan", "show", "alpha"]]) expect(withCurrentReviewers("said", other, place)).toBe("said");
  expect(withCurrentReviewers("usage: session", register, place)).toBe("usage: session");
});

test("a Codex session gets them from its registration command, run once", async () => {
  tree.write(".claude/agents/principal-engineer.md", "Know this shop.");
  const ran: string[] = [];
  const deps = crewDepsOn(stubRunner([]), { env: { CODEX_THREAD_ID: "c0ffee12-0f75-4623-beeb-95b1e6509824" } });
  const said = await runCodexCommand(["session", "register", "review", "alpha"], project, deps, async (command) => { ran.push(command.join(" ")); return "session: registered"; });
  expect(said).toContain(join(project, ".claude/agents/principal-engineer.md"));
  expect(ran).toEqual(["session register review alpha"]);
});

test("a review guide arrives whole behind its delivery check, or stops when a part is missing", () => {
  const answer = () => withInstructions("Another session edits alpha.", { root: project, project, mode: "review" });
  const guide = "# Review\n\n## Overview\n\nLead.\n\n~~~markdown\n## 2. An example\n~~~\n\n" + "Step.\n".repeat(5000) + "## 8. Report";
  const parts = { "skills/spec/review.md": guide, "skills/spec/references/specialists.md": "# Five\n\n```\n## Contract\n```" };
  for (const [file, text] of Object.entries(parts)) tree.write(file, text);
  for (const role of REVIEWERS) tree.write(`agents/${role}.md`, "Look.");
  const whole = answer();
  for (const [file, text] of Object.entries(parts)) expect(whole.includes(`<procedure file="${join(project, file)}">\n${text}\n</procedure>`), file).toBeTrue();
  const preview = whole.slice(0, 2000);
  for (const kept of [...Object.keys(parts).map(file => join(project, file)), "read these files whole before you register", "Another session edits alpha."]) expect(preview).toContain(kept);
  for (const file of Object.keys(parts)) {
    tree.write(file, "\n");
    expect(answer, file).toThrow(`${join(project, file)} is missing or empty`);
    tree.write(file, "# Back");
  }
});
