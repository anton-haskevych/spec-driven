import { expect, test } from "bun:test";
import { allowedFieldValues } from "../core/taxonomy";
import { specFieldsFrom } from "../graph/spec-fields";
import { creationPhase, preservesDecisions, validFilePlan, validPlanHeader } from "../plan/file-creation";
import { creation, creationFiles, type Draft } from "../runtime/codex/planning-entry-local";
import { planningAuthor } from "./codex-planning-fixture";
import { completePlan } from "./planning-complete";
import { dir, slug } from "./planning-fixture";
import { createTree } from "./tree";

const files = completePlan("propose").files;
const guide = "CLAUDE.md";
const first = "phases/phase-1-price.md";
const second = "phases/phase-2-post.md";
const index = "ledger/INDEX.md";

function replace(path: string, from: string | RegExp, to: string) {
  return files.map(file => file.path === path ? { path, text: file.text.replace(from, to) } : file);
}

function check(draft: Draft[], setup?: (write: (name: string, text: string) => void) => void) {
  const tree = createTree();
  try {
    setup?.(tree.write);
    const { scope } = planningAuthor(tree.root, tree.root);
    const sorted = creationFiles(slug, draft);
    return sorted && creation(scope, sorted);
  } finally { tree.cleanup(); }
}

test("two progress rows cannot silently share one phase and orphan the outward gate", () => {
  expect(check(files)).toBeDefined();
  expect(check(replace("progress.md", second, first))).toBeUndefined();
});

test("a new plan has a readable open row and actionable tasks for every phase", () => {
  for (const draft of [
    replace("progress.md", /[\s\S]+/, "# Progress\nWork soon"),
    replace("progress.md", "Phase 2", "Phase 1"),
    replace("progress.md", "Phase 1", "Next"),
    replace("progress.md", "[ ]", "[x]"),
    replace(first, "## Deliverables", "## Deliverables\n```"),
    replace(first, "[ ]", "[x]"),
    replace(second, "code: false", "code: false\npr: A"),
    replace(first, "pr: A", "pr: [A]"),
    replace(first, "pr: A", "pr: ??"),
    replace(first, "needs: []", "needs: [false]"),
    replace(first, "needs: []", "needs: [2]"),
    replace(second, "needs: [1]", "needs: [8]"),
    replace(guide, "status: draft", "status: draft\nneeds: [missing]"),
    replace(index, /- `principle-.*/, ""),
    replace(index, "principle-subtotal.md", "missing.md"),
    replace("pr-opening.md", "Run `bun", "gate: missing\n- [ ] Run `bun"),
  ]) expect(check(draft)).toBeUndefined();
});

test("code needs the complete file set while a task-only plan needs no PR checks", () => {
  for (const path of ["design.md", "technical.md", "code-map.md", "pr-opening.md"]) {
    expect(check(files.filter(file => file.path !== path)), path).toBeUndefined();
  }
  expect(check(replace(first, "pr: A", "code: false").filter(file => file.path !== "pr-opening.md"))).toBeDefined();
});

test("draft retains earlier decisions and must change an active-only guide for Git review", () => {
  const active = replace(guide, "status: draft", "status: active");
  const header = active.find(file => file.path === guide)!.text;
  for (const field of ["priority: p0", "due: 2027-01-01", "owner: Ana", "related: [shipping]"]) {
    expect(check(files, write => write(dir + "/" + guide, "---\nstatus: prep\n" + field + "\n---\n# Cart\n")), field).toBeUndefined();
  }
  expect(check(active, write => {
    write(".claude/taxonomy.md", "## status\n- `active`\n");
    write(dir + "/" + guide, header);
  })).toBeUndefined();
});

test("folder phases and named checks are validated with the same project readers", () => {
  const folder = "phases/phase-2-post/plan.md";
  const draft = replace("progress.md", second, folder).map(({ path, text }) => ({
    path: path === second ? folder : path,
    text: path === "pr-opening.md" ? text + "- [ ] gate: landing\n" : text,
  }));
  expect(check(draft)).toBeUndefined();
  expect(check(draft, write => write("docs/specs/_playbook/gates.md", "## landing\n- [ ] Test cart\n"))).toBeDefined();
});

test("new plans cannot hide invalid metadata behind warnings or omit the supplied taxonomy", () => {
  for (const [field, replacement] of [
    ["domain: [pricing]", ""], ["scope: [bugfix]", "scope: [other]"], ["area: [shop]", "area: [true]"],
    ["priority: p1", "priority: invalid"], ["updated:", "missing:"],
  ] as const) expect(check(replace(guide, field, replacement)), field).toBeUndefined();
});

test("a valid cross-spec relation uses the proposed node and rejects a loop", () => {
  const draft = replace(guide, "status: draft", "status: draft\nneeds: [delivery]");
  const delivery = "docs/specs/delivery/CLAUDE.md";
  expect(check(draft, write => write(delivery, "---\nstatus: prep\n---\n"))).toBeDefined();
  expect(check(draft, write => write(delivery, "---\nstatus: prep\nneeds: [cart-totals]\n---\n"))).toBeUndefined();
});

test("the project can override the default scope while area and domain remain free-form", () => {
  const tree = createTree();
  try {
    const values = (field: string) => allowedFieldValues(tree.root, field);
    const text = files.find(file => file.path === guide)!.text;
    expect(validPlanHeader(text, "draft", values)).toBeTrue();
    tree.write(".claude/taxonomy.md", "## scope\n- `commerce`\n");
    expect(validPlanHeader(text, "draft", values)).toBeFalse();
    expect(validPlanHeader(text.replace("bugfix", "commerce"), "draft", values)).toBeTrue();
    expect(specFieldsFrom(text)).toMatchObject({ title: "Cart totals", status: "draft", meta: { priority: "p1" } });
  } finally { tree.cleanup(); }
});

test("approval preserves earlier relationships and routing decisions exactly", () => {
  const prep = { "part-of": "shop", supersedes: ["pricing"], ship: "hold-for-review", focus: "must", owner: "Ana" };
  const plan = { ...prep, status: "draft" };
  expect(preservesDecisions(prep, plan)).toBeTrue();
  for (const key of Object.keys(prep)) expect(preservesDecisions(prep, { ...plan, [key]: undefined }), key).toBeFalse();
});

test("named lanes must resolve unambiguously and cover every code phase", () => {
  const valid = (group: string) => {
    const draft = replace(second, "code: false", group);
    return validFilePlan(slug, new Map(draft.map(file => [file.path, file.text])), new Map());
  };
  expect(valid("pr: B")).toBeTrue();
  expect(valid("pr: A")).toBeTrue();
  expect(valid("pr: a")).toBeFalse();
  expect(valid("")).toBeFalse();
  expect(check(replace(first, "pr: A", ""))).toBeDefined();
});

test("only direct phase documents and folder plans participate in review", () => {
  for (const path of [first, "phases/phase-2-post/plan.md"]) expect(creationPhase(path)).toBeTrue();
  for (const path of ["phases/../plan.md", "phases/phase-2/other.md", "phases/a/b/plan.md", "ledger/task.md"])
    expect(creationPhase(path)).toBeFalse();
});
