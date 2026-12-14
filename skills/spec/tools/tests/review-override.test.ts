import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { PERSONAS, REVIEWERS, personaBindings, selectedPersona } from "../runtime/codex/personas";
import type { ReviewPanelPorts } from "../runtime/codex/review-panel";
import { reviewPrompts } from "../runtime/codex/review-panel-prompts";
import { assignmentCommand, independentSuccessor } from "../runtime/codex/review-assignment";
import { assessment, panelFixture } from "./codex-reviewer-receipts-fixture";
import { slug } from "./planning-fixture";
import { checkReviewOutput, overridePath, requiredOverride, reviewMarker, seedReviewRoles } from "./review-override";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let cwd: string;
const root = realpathSync(join(import.meta.dir, "../../../.."));
beforeEach(() => {
  tree = createTree();
  cwd = realpathSync(tree.root);
  seedReviewRoles({ dir: cwd, write: tree.write });
});
afterEach(() => tree.cleanup());

test("the override trial refuses both Markdown fallbacks", () => {
  const role = "prior-art-reviewer";
  expect(requiredOverride(cwd, root)).toBe(join(cwd, overridePath));
  unlinkSync(join(cwd, overridePath));
  const lower = join(cwd, ".claude/agents/prior-art-reviewer.md");
  expect(selectedPersona(cwd, root, role).file).toBe(lower);
  expect(() => requiredOverride(cwd, root)).toThrow();
  unlinkSync(lower);
  expect(selectedPersona(cwd, root, role).file).toBe(join(root, "agents/prior-art-reviewer.md"));
  expect(() => requiredOverride(cwd, root)).toThrow();
});

test("a valid replacement at the same path cannot satisfy the trial", () => {
  tree.write(overridePath, 'developer_instructions = "Check earlier discount rules."');
  expect(selectedPersona(cwd, root, "prior-art-reviewer").local).toBe(overridePath);
  expect(() => requiredOverride(cwd, root)).toThrow();
});

function panel(): Parameters<ReviewPanelPorts["synthesize"]>[0] {
  const { council } = reviewPrompts({ cwd, root, spec: slug });
  const seats = [
    ...council.map(({ role }) => ({ stage: "council" as const, role })),
    ...REVIEWERS.map(role => ({ stage: "specialists" as const, role, path: selectedPersona(cwd, root, role).file })),
  ].map(seat => ({ ...seat, id: "child-" + seat.role, turn: "turn-" + seat.role, status: "reported" as const }));
  const reports = seats.map(({ role }) => ({ role, text: role === "prior-art-reviewer"
    ? assessment("rethink") + " " + reviewMarker(cwd) : assessment("sound") }));
  return { seats, reports, batches: [] };
}

test("only the selected specialist's own assessment can demonstrate the override", () => {
  const { seats, reports } = panel();
  const check = () => checkReviewOutput(cwd, root, { kind: "synthesize", ok: false, seats, reports }, "reported");
  expect(check()).toBeTrue();
  const seat = seats.find(s => s.role === "prior-art-reviewer")!;
  const prior = reports.find(r => r.role === seat.role)!;
  const exact = prior.text;
  prior.text = reviewMarker(cwd);
  expect(check()).toBeFalse();
  prior.text = assessment("sound");
  reports[0]!.text = exact;
  expect(check()).toBeFalse();
  prior.text = exact;
  expect(check()).toBeFalse();
  reports[0]!.text = "Council opinion";
  seat.path = join(root, "agents/prior-art-reviewer.md");
  expect(check()).toBeFalse();
  seat.path = join(cwd, overridePath);
  seat.id = seats[0]!.id;
  expect(check()).toBeFalse();
});

test.each([...PERSONAS])("project overrides bind %s before canonical instructions", role => {
  const markdown = `.claude/agents/${role}.md`;
  const native = `.codex/agents/${role}.toml`;
  if (role === "prior-art-reviewer") unlinkSync(join(cwd, overridePath));
  tree.write(markdown, "Check project policy.");
  expect(selectedPersona(cwd, root, role).local).toBe(markdown);
  tree.write(native, `name = "${role}"\ndeveloper_instructions = "2026-12-12"`);
  expect(selectedPersona(cwd, root, role).local).toBe(native);
  const prep = personaBindings(cwd, root, false);
  if (!prep.ok) throw Error(prep.reason);
  expect(prep.value).toContain(`- ${role} → ${join(cwd, native)}`);
  expect(prep.value).not.toContain(markdown);

  tree.write(native, "developer_instructions = 2026-12-12");
  expect(() => selectedPersona(cwd, root, role)).toThrow();
  expect(personaBindings(cwd, root, false)).toMatchObject({
    ok: true, value: expect.stringContaining("Cannot verify " + role),
  });
  expect(personaBindings(cwd, root, true).ok).toBe(!REVIEWERS.some(name => name === role));
});

test("opaque identities stay case sensitive while saved author and child IDs stay excluded", () => {
  expect(independentSuccessor("Author", "author")).toBeTrue();
  expect(independentSuccessor("author", "author")).toBeFalse();
  expect(independentSuccessor("child", "author", ["child"])).toBeFalse();
});

test("the assignment cannot reuse the author or a saved child under another UUID spelling", async () => {
  const { panel: { pickup } } = await panelFixture(tree);
  const id = "abcd1234-0000-0000-0000-000000000000";
  const alias = id.replaceAll("-", "").toUpperCase();
  const command = () => assignmentCommand(pickup, "council_1", {});
  pickup.successor = alias;
  expect(command()).toContain(" council_1 ");
  pickup.outgoing = id;
  expect(command).toThrow("Unsafe assignment command");
  pickup.outgoing = "author";
  pickup.idleChildren = [id];
  expect(command).toThrow("Unsafe assignment command");
  pickup.successor = "Author";
  expect(command()).toContain(" council_1 ");
});
