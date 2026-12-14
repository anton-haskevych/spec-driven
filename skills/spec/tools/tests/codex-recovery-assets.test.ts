import { afterEach, beforeEach, expect, test } from "bun:test";
import { linkSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { inspectCandidate } from "../runtime/codex/candidate";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { createTree, type Tree } from "./tree";

const source = join(import.meta.dir, "../../../..");
const entry = "skills/spec/tools/codex.ts";
const claudeEntry = "skills/spec/tools/spec.ts";
const statusEntry = "skills/spec/tools/runtime/codex/record-status.ts";
const recovery = "skills/spec/tools/runtime/codex/native-rebind.ts";

async function runtimeImports() {
  const { metafile } = await Bun.build({ entrypoints: [entry, claudeEntry, statusEntry].map(path => join(source, path)), target: "bun", metafile: true });
  if (!metafile) throw Error("Missing Codex package graph");
  const graph = metafile.inputs;
  function reachable(start: string, dynamic: boolean) {
    const files = new Set([relative(process.cwd(), join(source, start))]);
    for (const file of files) {
      const node = graph[file];
      if (!node) throw Error("Unresolved package input " + file);
      for (const edge of node.imports) {
        if (!edge.external && (dynamic || edge.kind !== "dynamic-import")) files.add(edge.path);
      }
    }
    return new Set([...files].map(file => relative(source, file)));
  }
  const eager = reachable(entry, false);
  const packaged = reachable(entry, true).union(reachable(statusEntry, true)).union(reachable(claudeEntry, true));
  expect(packaged.has(claudeEntry)).toBeTrue();
  expect(packaged.has(statusEntry)).toBeTrue();
  const lazy = reachable(recovery, true).difference(eager);
  expect(packaged.has(recovery)).toBeTrue();
  expect(lazy.has(recovery)).toBeTrue();
  return { packaged, lazy };
}

let tree: Tree;
let root: string;
beforeEach(() => {
  tree = createTree("recovery-assets-");
  root = realpathSync(tree.root);
  copyCandidateFiles(root);
  rmSync(join(root, "skills/spec/tools/tests"), { recursive: true });
});
afterEach(() => tree?.cleanup());

test("both public CLIs and hooks import without a host, test files or consuming the caller's input", () => {
  const cwd = join(root, "skills/spec/tools");
  const hooks = new Bun.Glob("hooks/*.ts").scanSync({ cwd });
  for (const file of ["spec.ts", "codex.ts", ...hooks]) {
    const probe = `await import(${JSON.stringify("./" + file)}); console.log(await Bun.stdin.text());`;
    const result = Bun.spawnSync([process.execPath, "--no-install", "-e", probe], {
      cwd, env: { HOME: root, TMPDIR: root, PATH: root }, stdin: Buffer.from("untouched"), timeout: 5_000,
    });
    expect(result.exitCode, file + ": " + result.stderr.toString()).toBe(0);
    expect(result.stdout.toString(), file).toBe("untouched\n");
  }
});

function cli(...args: string[]) {
  const result = Bun.spawnSync([process.execPath, join(root, entry), ...args], {
    cwd: root, env: { HOME: root, TMPDIR: root, PATH: root }, timeout: 5_000,
  });
  expect(result.stderr.toString()).toBe("");
  return { code: result.exitCode, output: result.stdout.toString() };
}

test("the minimal public package verifies every lazy writer recovery dependency without executing it", async () => {
  const { packaged, lazy } = await runtimeImports();
  for (const file of new Bun.Glob("skills/spec/tools/**/*.ts").scanSync({ cwd: root })) {
    if (!packaged.has(file) && !file.startsWith("skills/spec/tools/hooks/")) rmSync(join(root, file));
  }
  const intact = cli("--assets");
  expect(intact.code, intact.output).toBe(0);
  expect(JSON.parse(intact.output)).toMatchObject({ root, revision: expect.stringMatching(/^sha256:/) });

  for (const file of lazy) {
    const path = join(root, file);
    const bytes = readFileSync(path);
    rmSync(path);
    expect(inspectCandidate(root), file).toMatchObject({ ok: false, reason: expect.stringContaining(file) });
    writeFileSync(path, bytes);
  }
  const path = join(root, recovery);
  writeFileSync(path, 'throw Error("unexpected recovery import");\n' + readFileSync(path, "utf8"));
  expect(cli("--assets").code).toBe(0);
});

test.each([recovery, "skills/spec/tools/runtime/writer-drained.ts"])("startup names the missing recovery asset %s", file => {
  rmSync(join(root, file));
  for (const args of [["--assets"], ["--recover-writers", "rebind"], ["--recover-writers", "rollback", "--reply"]]) {
    const result = cli(...args);
    expect(result.code).toBe(1);
    expect(result.output).toContain("writer recovery");
    expect(result.output).toContain(file);
    expect(result.output).toContain("fresh session");
  }
});

test("linked, non-file and empty recovery assets cannot bootstrap", () => {
  const path = join(root, recovery);
  const original = tree.write("copy.ts", readFileSync(path, "utf8"));
  rmSync(path);
  symlinkSync(original, path);
  expect(cli("--assets").code).toBe(1);
  rmSync(path);
  linkSync(original, path);
  expect(inspectCandidate(root).ok).toBeFalse();
  rmSync(path);
  mkdirSync(path);
  expect(inspectCandidate(root).ok).toBeFalse();
  rmSync(path, { recursive: true });
  writeFileSync(path, "");
  expect(inspectCandidate(root).ok).toBeFalse();
});

test("workflow package needs every instruction even before a revision is known", () => {
  const intact = cli("--assets");
  expect(intact.code).toBe(0);
  for (const file of ["skills/spec/crew-brief.md", "skills/spec/legacy-layout.md",
    "skills/persona-council/references/design.md", "skills/persona-council/references/rank.md"]) {
    const path = join(root, file);
    const original = readFileSync(path);
    rmSync(path);
    const missing = cli("--assets");
    expect(missing.code, file).toBe(1);
    expect(missing.output).toContain(file);
    writeFileSync(path, "  \n");
    expect(cli("--assets").code, file).toBe(1);
    writeFileSync(path, original);
    expect(cli("--assets")).toEqual(intact);
  }
});

test("workflow package rejects redirected discovery at the same version", () => {
  const intact = cli("--assets");
  expect(intact.code).toBe(0);
  for (const key of ["skills", "agents", "hooks", "source"]) {
    const file = join(root, ".claude-plugin", key === "source" ? "marketplace.json" : "plugin.json");
    const original = readFileSync(file);
    const data = JSON.parse(original.toString());
    if (key === "source") data.plugins[0].source = "../other";
    else data[key] = "./elsewhere";
    writeFileSync(file, JSON.stringify(data));
    const changed = cli("--assets");
    expect(changed.code, key).toBe(1);
    expect(changed.output).toContain("discovery");
    writeFileSync(file, original);
    expect(cli("--assets")).toEqual(intact);
  }
});
