import { expect, test } from "bun:test";
import { parseIdeaInvocation } from "../runtime/codex/invocation";
import { archiveIdea, creation, creationFiles, ideaEdit, ideaPaths, promotion, unbriefedResearch, type Draft } from "../runtime/codex/planning-entry-local";
import { planningStep, researchGuidance } from "../runtime/codex/planning-request";
import { reviewStage } from "../runtime/codex/planning-review";
import { planningAuthor } from "./codex-planning-fixture";
import { completePlan } from "./planning-complete";
import { sequencedRunner } from "./stub-runner";
import { createTree } from "./tree";
import { brief, dir, plan, quote, research, slug } from "./planning-fixture";

function files() {
  const drafts: Draft[] = [];
  plan({ write(path, text) { drafts.push({ path: path.slice(dir.length + 1), text }); } });
  return drafts;
}

test("a private author can request only a separate Codex review step", () => {
  for (const stage of ["question", "confirm", "handoff", "reconcile"]) {
    const request = { action: "review", stage };
    expect(reviewStage(request)).toBe(stage);
    expect(reviewStage({ ...request, host: "codex" })).toBe(stage);
    for (const invalid of [{ host: "claude" }, { host: "other" }, { host: undefined }, { reviewer: "mine" },
      { author: "mine" }, { approved: true }, { action: "handoff" }, { stage: "send" }, { cwd: "/alias" }])
      expect(reviewStage({ ...request, ...invalid })).toBeUndefined();
  }
});

function localDraft(before?: string, after = "") {
  const draft = completePlan("propose").files.map(({ path, text }) => ({ path, text: before ? text.replace(before, after) : text }));
  return creationFiles(slug, draft)!;
}

test("local promotion and creation use active when the project omits prep and draft", () => {
  const tree = createTree();
  try {
    const { scope } = planningAuthor(tree.root, tree.root);
    tree.write(ideaPaths(slug).open, "---\ntitle: Cart totals\n---\n" + quote);
    tree.write(".claude/taxonomy.md", "## status\n- `done`\n");
    expect(promotion(scope, brief, "2026-12-12")).toBeUndefined();
    tree.write(".claude/taxonomy.md", "## status\n- `active`\n- `done`\n");
    const stub = promotion(scope, brief, "2026-12-12")?.find(edit => edit.path === dir + "/CLAUDE.md");
    expect(stub?.text).toContain("status: active");
    tree.write(dir + "/CLAUDE.md", stub!.text!);
    expect(creation(scope, localDraft("status: draft", "status: active"))).toBeDefined();
    expect(creation(scope, localDraft())).toBeUndefined();
    tree.write(".claude/taxonomy.md", "## status\n- `prep`\n- `active`\n- `draft`\n");
    expect(creation(scope, localDraft())).toBeUndefined();
  } finally { tree.cleanup(); }
});

test("local drafts honor project taxonomy values and allow free-form fields elsewhere", () => {
  const tree = createTree();
  try {
    const { scope } = planningAuthor(tree.root, tree.root);
    const draft = localDraft("area: [shop]", "area: [shop, outside]");
    expect(creation(scope, draft)).toBeDefined();
    tree.write(".claude/taxonomy.md", "## area\n- `shop`\n## domain\n- `pricing`\n## scope\n- `bugfix`\n");
    expect(creation(scope, draft)).toBeUndefined();
    expect(creation(scope, localDraft("domain: [pricing]", "domain: [other]"))).toBeUndefined();
    expect(creation(scope, localDraft("scope: [bugfix]", ""))).toBeUndefined();
    expect(creation(scope, localDraft())).toBeDefined();
  } finally { tree.cleanup(); }
});

test("a new plan needs an open decision for each declared gate", () => {
  const tree = createTree();
  try {
    const { scope } = planningAuthor(tree.root, tree.root);
    const gate = "- [ ] Gate: owner approval";
    for (const replacement of ["", "- [x] Gate: owner approval", "```\n" + gate + "\n```", gate + "\n- [x] Gate: copy"]) {
      expect(creation(scope, localDraft(gate, replacement)), replacement).toBeUndefined();
    }
    expect(creation(scope, localDraft("gate: outward", "gate: design"))).toBeDefined();
    expect(creation(scope, localDraft("gate: outward", "gate: invalid"))).toBeUndefined();
    expect(creation(scope, localDraft("gate: outward", ""))).toBeUndefined();
  } finally { tree.cleanup(); }
});

test("private planning takes only step data and binds every step to the controller's location", () => {
  const scope = { cwd: "/pilot", legacyProjectDir: "/original", revision: "pinned", spec: slug };
  const idea = { action: "idea" as const, request: "idea " + quote, title: "Cart totals", keywords: "cart", paths: ["src/cart.ts"] };
  const resume = { action: "resume-idea" as const, keywords: idea.keywords, paths: idea.paths };
  for (const step of [idea, resume, { action: "prep" },
    { action: "prep", brief: quote }, { action: "research" }, completePlan("propose"), completePlan("create")] as const) {
    expect(planningStep(scope, step)).toEqual({ ...scope, ...step });
    for (const key of [...Object.keys(scope), "threadId", "author", "fromPrep", "approved", "decisions", "handoff"]) {
      expect(planningStep(scope, { ...step, [key]: "supplied" }), key).toBeUndefined();
    }
  }
  for (const invalid of [null, [], { ...idea, stage: "question" }, { ...idea, stage: "reply" }, { ...idea, stage: "confirm" }, { ...idea, stage: "question", paths: [1] },
    { ...resume, stage: "question" }, { ...resume, stage: "confirm" }, { ...resume, stage: "question", title: "Replacement" },
    { ...resume, stage: "reply", request: "another idea" }, { ...resume, stage: "reply", paths: [1] },
    { action: "prep", brief: null }, { action: "research", files: [] },
    { action: "propose", files: [{ path: "CLAUDE.md", text: quote, author: "supplied" }] },
    { action: "create", files: [null] }, { action: "confirm" }, { action: "handoff" }, { action: "publish" }]) {
    expect(planningStep(scope, invalid)).toBeUndefined();
  }
});

test("complete cart plan proposes the same cents cases and open owner gate it creates", () => {
  const proposal = completePlan("propose");
  expect(completePlan("create")).toEqual({ action: "create", files: proposal.files });
  expect(creationFiles(slug, proposal.files)).toHaveLength(proposal.files.length);
  const docs = new Map(proposal.files.map(({ path, text }) => [path, text]));
  expect(docs.get("design.md")).toContain("fixed $10 once and take 20% of the original subtotal");
  expect(docs.get("design.md")).toContain("$100 cart the shopper saves $10 plus $20 and pays $70");
  expect(docs.get("technical.md")).toContain("integer cents");
  expect(docs.get("technical.md")).toContain("| 10000 | 1000 | 2000 | 7000 |");
  expect(docs.get("phases/phase-2-post.md")).toContain("needs: [1]\ncode: false\ngate: outward");
  expect(docs.get("phases/phase-2-post.md")).toContain("- [ ] Gate: owner approval\n- [ ] Send release note");
  for (const { text } of proposal.files) expect(text).not.toMatch(/^- \[x\]/im);
});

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

test("resumed prep asks for just the missing research lens", () => {
  const tree = createTree();
  try {
    const { scope } = planningAuthor(tree.root, tree.root);
    const guidance = () => researchGuidance({ ...scope, legacyProjectDir: scope.original });
    research({ write(path, text) { if (path.includes("wave-1")) tree.write(path, text); } });
    expect(guidance()).toContain("lens: craft");
    expect(guidance()).not.toContain("lens: implementation");
    research(tree);
    expect(guidance()).toContain("No new research commit is required");
  } finally { tree.cleanup(); }
});
