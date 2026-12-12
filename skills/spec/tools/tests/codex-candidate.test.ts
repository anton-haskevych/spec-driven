import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, existsSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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
  copyCandidateFiles(tree.root);
});
afterEach(() => tree?.cleanup());

test("copied source identifies actual bytes without Git or installed runtime dependencies", () => {
  expect(existsSync(join(tree.root, ".git"))).toBe(false);
  expect(existsSync(join(tree.root, "node_modules"))).toBe(false);
  const result = inspectCandidate(tree.root);
  expect(result).toMatchObject({ ok: true, value: { root: realpathSync(tree.root), version: sourceVersion, revision: expect.stringMatching(/^sha256:[a-f0-9]{64}$/) } });
  const native = JSON.parse(readFileSync(join(tree.root, ".codex-plugin/plugin.json"), "utf8"));
  expect(native.skills).toBe("./skills/");
  const versions = Bun.spawnSync(["python3", join(tree.root, "scripts/version.py")]);
  expect(versions.exitCode).toBe(0);
  expect(versions.stdout.toString()).toContain(`All version declarations match: ${sourceVersion}`);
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
  expect(Bun.spawnSync(["python3", join(tree.root, "scripts/version.py")]).exitCode).not.toBe(0);
});

test("candidate rejects invalid manifests and skill roots instead of guessing another package", () => {
  const path = join(tree.root, ".codex-plugin/plugin.json");
  const original = JSON.parse(readFileSync(path, "utf8"));
  for (const patch of [{ hooks: undefined }, { hooks: "./hooks/hooks.json" }, { skills: "../outside" }, { name: "different" }, { version: "" }]) {
    writeFileSync(path, JSON.stringify({ ...original, ...patch }));
    expect(inspectCandidate(tree.root).ok).toBe(false);
  }
});

test("native discovery assets must be present in the executing package", () => {
  const path = "skills/spec/tools/runtime/codex/probe.ts";
  const file = join(tree.root, path);
  rmSync(file);
  expect(inspectCandidate(tree.root).ok).toBe(false);
  symlinkSync(join(source, path), file);
  expect(inspectCandidate(tree.root).ok).toBe(false);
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

test("the ownership protection helper must ship with the pilot", () => {
  rmSync(join(tree.root, "skills/spec/tools/runtime/writer-protection.ts"));
  expect(inspectCandidate(tree.root)).toMatchObject({ ok: false, reason: expect.stringContaining("missing or unreadable") });
});

test("both Claude hook scopes require their packaged entry points before bootstrap", () => {
  const handlers = ["spec-writes", "unsaved-work", "lesson-recall", "plan-changed", "spec-file-check", "context-budget"];
  for (const path of ["hooks/hooks.json", ...handlers.map((name) => `skills/spec/tools/hooks/${name}.ts`)]) {
    const file = join(tree.root, path);
    rmSync(file);
    expect(inspectCandidate(tree.root).ok, path).toBe(false);
    cpSync(join(source, path), file);
  }
});

test("a partial skill inventory cannot bootstrap even when fingerprinted after removal", () => {
  const instructions = [...SUB_COMMANDS].map(mode => `skills/spec/${mode}.md`);
  const skills = new Bun.Glob("skills/*/SKILL.md").scanSync({ cwd: source });
  for (const path of [...instructions, ...skills, "skills/spec/tools/runtime/legacy-writer.ts",
    "codex-hooks/hooks.json", "skills/spec/tools/hooks/codex.ts", "skills/spec/principles.md",
    "skills/persona-council/references/code.md", "skills/explore-waves/agents/openai.yaml"]) {
    const file = join(tree.root, path);
    rmSync(file);
    expect(inspectCandidate(tree.root), path).toMatchObject({
      ok: false, reason: expect.stringContaining("missing or unreadable"),
    });
    cpSync(join(source, path), file);
  }
});

const requiredNativeModules = ["pickup", "pickup-native", "pickup-state", "record-status", "page-summary"];

test("a partial review binding cannot bootstrap", () => {
  for (const path of [...PERSONAS.map((role) => `agents/${role}.md`), "skills/spec/review.md", "skills/spec/native-review.md",
    "skills/code-quality-review/SKILL.md", "skills/spec/tools/runtime/codex/personas.ts", "skills/spec/tools/runtime/codex/review-commit.ts"]) {
    const file = join(tree.root, path);
    rmSync(file);
    expect(inspectCandidate(tree.root).ok, path).toBe(false);
    cpSync(join(source, path), file);
  }
});

test("a partial planning workflow cannot bootstrap", () => {
  for (const path of ["idea.md", "prep.md", "create.md", "archetypes.md", "tools/runtime/planning.ts", "tools/context/planning.ts"]) {
    const file = join(tree.root, "skills/spec", path);
    rmSync(file);
    expect(inspectCandidate(tree.root).ok, path).toBe(false);
    cpSync(join(source, "skills/spec", path), file);
  }
});

test.each(requiredNativeModules)("a missing %s module blocks the entire candidate", (name) => {
  rmSync(join(tree.root, "skills/spec/tools/runtime/codex", name + ".ts"));
  expect(inspectCandidate(tree.root)).toMatchObject({ ok: false, reason: expect.stringContaining("missing or unreadable") });
});

test.each(requiredNativeModules)("a symlink to identical bytes in %s blocks the candidate", (name) => {
  const path = `skills/spec/tools/runtime/codex/${name}.ts`;
  const file = join(tree.root, path);
  const original = readFileSync(file);
  expect(inspectCandidate(tree.root).ok).toBe(true);

  rmSync(file);
  symlinkSync(join(source, path), file);
  expect(readFileSync(file)).toEqual(original);
  expect(inspectCandidate(tree.root)).toMatchObject({
    ok: false,
    reason: `candidate asset is linked outside its packaged path: ${path}`,
  });
});

test.each(requiredNativeModules)("a same-size edit to %s changes the fingerprint at the same version", (name) => {
  const file = join(tree.root, "skills/spec/tools/runtime/codex", name + ".ts");
  const original = readFileSync(file, "utf8");
  writeFileSync(file, `${original}\n// A\n`);
  const before = inspectCandidate(tree.root);
  if (!before.ok) throw new Error(before.reason);

  writeFileSync(file, `${original}\n// B\n`);
  const after = inspectCandidate(tree.root);
  if (!after.ok) throw new Error(after.reason);
  expect(after.value.version).toBe(before.value.version);
  expect(after.value.revision).not.toBe(before.value.revision);
});
