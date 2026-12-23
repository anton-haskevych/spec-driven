import { expect, test } from "bun:test";
import { parseIdeaInvocation } from "../runtime/codex/invocation";
import { archiveIdea, creationFiles, ideaEdit, ideaPaths, unbriefedResearch, type Draft } from "../runtime/codex/planning-entry-local";
import { planningAuthor } from "./codex-planning-fixture";
import { sequencedRunner } from "./stub-runner";
import { createTree } from "./tree";
import { dir, plan, quote, slug } from "./planning-fixture";

function files() {
  const drafts: Draft[] = [];
  plan({ write(path, text) { drafts.push({ path: path.slice(dir.length + 1), text }); } });
  return drafts;
}

test("planning approval covers the exact bytes of every file in a stable order", () => {
  const draft = files();
  const sorted = creationFiles(slug, draft);
  expect(sorted).toHaveLength(draft.length);
  expect(creationFiles(slug, draft.toReversed())).toEqual(sorted);
  expect(creationFiles(slug, draft.map(file => ({ ...file, text: file.text + "\n" })))).not.toEqual(sorted);
  const append = (suffix: string) => creationFiles(slug, draft.map(file => ({ ...file, text: file.text + suffix })));
  expect(append("💃")).toHaveLength(draft.length);
  for (const invalid of ["\0", "\ud800", "\udc00"]) expect(append(invalid)).toBeUndefined();
  expect(creationFiles(slug, draft.filter(file => file.path !== "ledger/INDEX.md"))).toBeUndefined();
  expect(creationFiles(slug, draft.filter(file => !file.path.startsWith("phases/")))).toBeUndefined();
});

test.each(["../escape.md", "phases/../progress.md", "research/craft.md", "product-brief.md",
  "progress.md", "ledger/index.md", "src/cart.ts", ".gitattributes", "phases/code.md\0a"])(
  "local creation excludes duplicate and unrelated path %s", path => {
    expect(creationFiles(slug, [...files(), { path, text: "unapproved" }])).toBeUndefined();
  },
);

test("private capture and append preserve canonical and alias text", () => {
  const root = "/plugin";
  const flags = ["--idea-slug", slug, "--legacy-project", "/original", "--revision", "expected"];
  const canonical = [...flags, "--skill", root + "/skills/spec/SKILL.md", "--request", "idea " + quote];
  const alias = [...flags, "--skill", root + "/skills/spec-idea/SKILL.md", "--request", quote];
  expect(parseIdeaInvocation([...canonical, "--", "capture", "Totals"], root)).toMatchObject({ stage: "question", quote, title: "Totals" });
  expect(parseIdeaInvocation(["reply", ...alias, "--", "append"], root)).toMatchObject({ stage: "reply", quote, title: undefined });
  for (const tail of [["prep"], ["push"], ["capture"], ["append", "extra"], ["capture", "Totals", "approve"]]) {
    expect(parseIdeaInvocation([...alias, "--", ...tail], root)).toBeUndefined();
  }
  expect(parseIdeaInvocation([...alias, "--confirmed", "--", "append"], root)).toBeUndefined();
  expect(parseIdeaInvocation([...canonical.slice(0, -1), quote, "--", "append"], root)).toBeUndefined();
});

test.each(["close", "drop"] as const)("private %s binds the operation, slug and reason to the request", action => {
  const root = "/plugin";
  const args = ["--idea-slug", slug, "--legacy-project", "/original", "--revision", "expected",
    "--skill", root + "/skills/spec/SKILL.md", "--request"];
  const prefix = "idea " + action + " " + slug + " ";
  const request = prefix + quote;
  const parse = (text: string, ...extra: string[]) => parseIdeaInvocation([...args, text, "--", action, ...extra], root);
  expect(parse(request)).toMatchObject({ action, spec: slug, reason: quote, stage: "question" });
  for (const text of [prefix.trim(), prefix + " ", prefix + "fixed\nowner: stranger", "idea " + quote,
    request.replace(slug, slug + "-other"), request.replace(action, "append")]) {
    expect(parse(text)).toBeUndefined();
  }
  expect(parse(request, "replacement")).toBeUndefined();
  expect(parseIdeaInvocation([...args, request, "--confirmed", "--", action], root)).toBeUndefined();
});

test("archiving requires one unresolved idea with no conflicting plan or closed file", () => {
  const tree = createTree();
  try {
    const { open, closed } = ideaPaths(slug);
    const archive = () => archiveIdea({ cwd: tree.root, spec: slug }, { action: "close", reason: "fixed in a3f9c21" });
    const note = (extra = "") => "---\ntitle: Cart totals\n" + extra + "---\n" + quote;
    expect(archive()).toBeUndefined();
    for (const text of ["no header", note().replace(quote, ""), note("resolution: dropped\n"),
      note("resolution: []\n"), note("resolution:\n"), note("priority: invalid\n")]) {
      tree.write(open, text);
      expect(archive(), text).toBeUndefined();
    }
    tree.write(open, note());
    expect(archive()?.remove).toEqual({ path: open, before: note() });
    tree.write(closed, note("resolution: earlier\n"));
    expect(archive()).toBeUndefined();
    const seeded = "seeded";
    tree.write(ideaPaths(seeded).open, note());
    tree.write("docs/specs/" + seeded + "/seed.md", quote);
    expect(archiveIdea({ cwd: tree.root, spec: seeded }, { action: "drop", reason: "duplicate" })).toBeUndefined();
  } finally { tree.cleanup(); }
});

test("append preserves the open idea's bytes and refuses duplicates, resolutions and collisions", () => {
  const tree = createTree();
  try {
    const scope = { cwd: tree.root, spec: slug };
    const { open, closed } = ideaPaths(slug);
    const before = "---\ntitle: Cart totals\npriority: p1\ndue: 2027-01-01\n---\nExact original.";
    expect(ideaEdit(scope, quote)).toBeUndefined();
    tree.write(open, before);
    expect(ideaEdit(scope, quote)).toEqual({ path: open, before, text: before + "\n" + quote + "\n" });
    expect(ideaEdit(scope, "Exact original.")).toBeUndefined();
    expect(ideaEdit(scope, quote, "Replacement")).toBeUndefined();
    tree.write(open, before.replace("priority:", "resolution: dropped\npriority:"));
    expect(ideaEdit(scope, quote)).toBeUndefined();
    tree.write(open, before);
    tree.write(closed, before);
    expect(ideaEdit(scope, quote)).toBeUndefined();
  } finally { tree.cleanup(); }
});

test("only a committed research folder with an optional prep stub can supply a missing brief", () => {
  const tree = createTree();
  try {
    const { scope } = planningAuthor(tree.root, tree.root);
    const base = "a".repeat(40);
    const path = dir + "/research/wave.md";
    const row = (file: string) => "100644 blob " + base + "\t" + file + "\0";
    function paths(stdout: string, parent = "") {
      const runner = sequencedRunner([
        [["git", "ls-tree", "-z", "HEAD"], [{ stdout: parent }]],
        [["git", "ls-files"], [{}]],
        [["git", "ls-tree", "-r", "-z", base], [{ stdout }]],
      ]);
      return unbriefedResearch(scope, runner, base);
    }
    expect(paths(row(path))).toEqual([path]);
    expect(paths(row(path), row(ideaPaths(slug).closed))).toBeUndefined();
    const stub = dir + "/CLAUDE.md";
    tree.write(stub, "---\nstatus: draft\n---\n");
    expect(paths(row(stub) + row(path))).toBeUndefined();
    for (const suffix of ["seed.md", "phases/one.md", "product-brief.md", "research/sub/file.md"]) {
      expect(paths(row(path) + row(dir + "/" + suffix))).toBeUndefined();
    }
    expect(paths(row(path).slice(0, -1))).toBeUndefined();
    expect(paths(row(path).replace("100644", "120000"))).toBeUndefined();
  } finally { tree.cleanup(); }
});

