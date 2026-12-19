import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { syncVersions } from "../../../../scripts/version";
import { SUB_COMMANDS } from "../context/request";
import { inspectCandidate } from "../runtime/codex/candidate";
import { PERSONAS } from "../runtime/codex/personas";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { createTree, type Tree } from "./tree";

const source = join(import.meta.dir, "../../../..");
const sourceVersion = JSON.parse(readFileSync(join(source, ".codex-plugin/plugin.json"), "utf8")).version;
let tree: Tree;
beforeEach(() => {
  tree = createTree("candidate-");
  copyCandidateFiles(tree.root, { includeTests: false });
});
afterEach(() => tree?.cleanup());

test("copied source identifies actual bytes without Git or installed runtime dependencies", () => {
  expect(existsSync(join(tree.root, ".git"))).toBe(false);
  expect(existsSync(join(tree.root, "node_modules"))).toBe(false);
  expect(existsSync(join(tree.root, "skills/spec/tools/tests"))).toBe(false);
  const original = inspectCandidate(source);
  if (!original.ok) throw Error(original.reason);
  expect(original.value.revision).toMatch(/^sha256:[a-f0-9]{64}$/);
  expect(inspectCandidate(tree.root)).toEqual({
    ok: true, value: { root: realpathSync(tree.root), version: sourceVersion, revision: original.value.revision },
  });
  const native = JSON.parse(readFileSync(join(tree.root, ".codex-plugin/plugin.json"), "utf8"));
  expect(native.skills).toBe("./skills/");
  expect(syncVersions(tree.root)).toBe(sourceVersion);
});

test("same catalog version cannot hide changed candidate code or canonical workflow", () => {
  const before = inspectCandidate(tree.root);
  if (!before.ok) throw new Error(before.reason);
  for (const path of ["hooks/hooks.json", "codex-hooks/hooks.json", "skills/spec/tools/hooks/codex.ts", "skills/spec/tools/spec.ts",
    "skills/spec/execute.md", "skills/spec/installed-local-cycle.md", "agents/principal-engineer.md", "skills/spec/scripts/spec-bump.sh"]) {
    const original = readFileSync(join(tree.root, path), "utf8");
    writeFileSync(join(tree.root, path), `${original}\nchanged\n`);
    const after = inspectCandidate(tree.root);
    if (!after.ok) throw new Error(after.reason);
    expect(after.value.version).toBe(before.value.version);
    expect(after.value.revision, path).not.toBe(before.value.revision);
    writeFileSync(join(tree.root, path), original);
  }
});

test("missing assets refuse and packaging metadata stays in the existing version gate", () => {
  rmSync(join(tree.root, "skills/spec/taxonomy.md"));
  expect(inspectCandidate(tree.root)).toMatchObject({ ok: false, reason: expect.stringContaining("missing or unreadable") });
  expect(inspectCandidate("/missing").ok).toBe(false);
  const manifestPath = join(tree.root, ".codex-plugin/plugin.json");
  const native = JSON.parse(readFileSync(manifestPath, "utf8"));
  writeFileSync(manifestPath, JSON.stringify({ ...native, version: "different" }));
  expect(() => syncVersions(tree.root)).toThrow("Version declarations disagree");
  expect(syncVersions(tree.root, "1.2.3")).toBe("1.2.3");
  for (const path of [".claude-plugin/plugin.json", ".codex-plugin/plugin.json"])
    expect(JSON.parse(readFileSync(join(tree.root, path), "utf8")).version).toBe("1.2.3");
  const marketplace = JSON.parse(readFileSync(join(tree.root, ".claude-plugin/marketplace.json"), "utf8"));
  expect(marketplace.plugins).toContainEqual(expect.objectContaining({ name: "spec-driven", version: "1.2.3" }));
});

test("candidate rejects invalid manifests and skill roots instead of guessing another package", () => {
  const path = join(tree.root, ".codex-plugin/plugin.json");
  const original = JSON.parse(readFileSync(path, "utf8"));
  for (const patch of [{ hooks: undefined }, { hooks: "./hooks/hooks.json" }, { skills: "../outside" }, { name: "different" }, { version: "" }]) {
    writeFileSync(path, JSON.stringify({ ...original, ...patch }));
    expect(inspectCandidate(tree.root).ok).toBe(false);
  }
});

test("a root alias reports the actual package and cannot conceal version disagreement", () => {
  const alias = join(tree.root, "alias");
  symlinkSync(tree.root, alias, "dir");
  expect(inspectCandidate(alias)).toEqual(inspectCandidate(tree.root));
  const file = join(tree.root, ".codex-plugin/plugin.json");
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...manifest, version: "0.0.0" }));
  expect(inspectCandidate(alias).ok).toBe(false);
});

test("the installed workflow requires its instructions, agents, handlers and planning helpers", () => {
  const handlers = ["spec-writes", "unsaved-work", "lesson-recall", "plan-changed", "spec-file-check", "context-budget", "codex"];
  const files = [
    ...new Bun.Glob("skills/*/SKILL.md").scanSync({ cwd: source }),
    ...[...SUB_COMMANDS].map(mode => `skills/spec/${mode}.md`),
    ...PERSONAS.map(role => `agents/${role}.md`),
    ...handlers.map(name => `skills/spec/tools/hooks/${name}.ts`),
    "hooks/hooks.json", "codex-hooks/hooks.json", "skills/spec/native-review.md",
    "skills/spec/principles.md", "skills/spec/archetypes.md", "skills/persona-council/references/code.md",
    "skills/explore-waves/agents/openai.yaml", "skills/spec/tools/runtime/legacy-writer.ts",
    "skills/spec/tools/runtime/writer-protection.ts", "skills/spec/tools/runtime/planning.ts",
    "skills/spec/tools/context/planning.ts", "skills/spec/tools/runtime/codex/personas.ts",
    "skills/spec/tools/runtime/codex/review-commit.ts",
    ...["ordinary-context", "ordinary-work", "native-crew", "worker-start-native"].map(name => `skills/spec/tools/runtime/codex/${name}.ts`),
  ];
  for (const path of files) {
    const file = join(tree.root, path);
    rmSync(file);
    expect(inspectCandidate(tree.root), path).toMatchObject({ ok: false, reason: expect.stringContaining(path) });
    cpSync(join(source, path), file);
  }
  expect(inspectCandidate(tree.root).ok).toBeTrue();
}, 20_000);

test("a native module cannot disappear, redirect or change at the same catalog version", () => {
  const before = inspectCandidate(tree.root);
  if (!before.ok) throw Error(before.reason);
  for (const name of ["probe", "pickup", "pickup-native", "pickup-state", "record-status", "page-summary", "ordinary-planning", "ordinary-crew"]) {
    const path = `skills/spec/tools/runtime/codex/${name}.ts`;
    const file = join(tree.root, path);
    const original = readFileSync(file);
    rmSync(file);
    expect(inspectCandidate(tree.root), path).toMatchObject({ ok: false, reason: expect.stringContaining(path) });
    symlinkSync(join(source, path), file);
    expect(readFileSync(file)).toEqual(original);
    expect(inspectCandidate(tree.root), path).toMatchObject({
      ok: false, reason: `candidate asset is linked outside its packaged path: ${path}`,
    });
    rmSync(file);
    const changed = Buffer.from(original);
    changed[0] = changed[0]! ^ 1;
    writeFileSync(file, changed);
    const after = inspectCandidate(tree.root);
    if (!after.ok) throw Error(after.reason);
    expect(after.value.version).toBe(before.value.version);
    expect(after.value.revision, path).not.toBe(before.value.revision);
    writeFileSync(file, original);
  }
  expect(inspectCandidate(tree.root)).toEqual(before);
}, 20_000);
