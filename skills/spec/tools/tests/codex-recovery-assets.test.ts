import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { inspectCandidate } from "../runtime/package/candidate";
import knip from "../../../../knip.jsonc";
import { importedFiles } from "../runtime/package/imports";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { createTree, type Tree } from "./tree";

const source = join(import.meta.dir, "../../../..");
const entry = "skills/spec/tools/codex.ts";
const deep = "skills/spec/tools/runtime/codex/worker-history.ts";

const tools = "skills/spec/tools/";
const hooks = ["hooks/hooks.json", "codex-hooks/hooks.json", "skills/spec/SKILL.md"].flatMap(file =>
  [...readFileSync(join(source, file), "utf8").matchAll(/tools\/(hooks\/[\w-]+)\.ts/g)].map(match => match[1]!));
const entries = ["spec", "codex", "commands/crew/coordinator-main", "sync/sender-main", "commands/document-main", "sync/look-main", "plan/upkeep-main", ...new Set(hooks)]
  .map(name => tools + name + ".ts");

test("the unused-code check starts from exactly the live entries", () => {
  const { entry }: { entry: string[] } = knip;
  const starts = entry.filter(pattern => pattern.endsWith("!")).flatMap(pattern =>
    [...new Bun.Glob(pattern.slice(0, -1)).scanSync({ cwd: source })]);
  expect(starts.sort()).toEqual(entries.toSorted());
});

async function bundledImports() {
  const { metafile } = await Bun.build({ entrypoints: entries.map(path => join(source, path)), target: "bun", metafile: true });
  if (!metafile) throw Error("Missing package graph");
  const packaged = (path: string) => relative(source, join(process.cwd(), path));
  return new Map(Object.entries(metafile.inputs).map(([file, node]) =>
    [packaged(file), node.imports.filter(edge => !edge.external).map(edge => packaged(edge.path))]));
}

const onlyTypes = (file: string) => !new Bun.Transpiler({ loader: "ts" }).transformSync(readFileSync(join(source, file), "utf8")).trim();

test("the import scan agrees with Bun's graph from every live entry", async () => {
  const graph = await bundledImports();
  const scanned = (file: string) => importedFiles(file, readFileSync(join(source, file), "utf8"));
  for (const [file, imports] of graph) expect(scanned(file), file).toEqual(expect.arrayContaining(imports));
  const reached = new Set(entries);
  for (const file of reached) for (const next of scanned(file)) reached.add(next);
  // What only the scan reaches is imported for its types. Code there would never run, unless a lint rule uses it.
  const lint = [...new Bun.Glob("lint/*.ts").scanSync({ cwd: source })].flatMap(scanned);
  expect([...reached].filter(file => !graph.has(file) && !onlyTypes(file) && !lint.includes(file))).toEqual([]);
});

let tree: Tree;
let root: string;
beforeEach(() => {
  tree = createTree("recovery-assets-");
  root = realpathSync(tree.root);
  copyCandidateFiles(root, { includeTests: false });
});
afterEach(() => tree?.cleanup());

test("both public CLIs and hooks import without a host, test files or consuming the caller's input", async () => {
  const cwd = join(root, "skills/spec/tools");
  const hooks = new Bun.Glob("hooks/*.ts").scanSync({ cwd });
  await Promise.all(["spec.ts", "codex.ts", ...hooks].map(async file => {
    const probe = `await import(${JSON.stringify("./" + file)}); console.log(await Bun.stdin.text());`;
    const child = Bun.spawn([process.execPath, "--no-install", "-e", probe], {
      cwd, env: { HOME: root, TMPDIR: root, PATH: root }, stdin: Buffer.from("untouched"), stderr: "pipe", timeout: 5_000,
    });
    const [output, problem, code] = await Promise.all([child.stdout.text(), child.stderr.text(), child.exited]);
    expect(code, file + ": " + problem).toBe(0);
    expect(output, file).toBe("untouched\n");
  }));
});

function assetsFromCli() {
  const result = Bun.spawnSync([process.execPath, join(root, entry), "--assets"], {
    cwd: root, env: { HOME: root, TMPDIR: root, PATH: root }, timeout: 5_000,
  });
  expect(result.stderr.toString()).toBe("");
  return { code: result.exitCode, output: result.stdout.toString() };
}

test("startup names any missing module", () => {
  const module = tools + "core/json.ts";
  for (const file of [deep, tools + "core/env.ts", module]) {
    const path = join(root, file);
    const bytes = readFileSync(path);
    rmSync(path);
    expect(inspectCandidate(root), file).toMatchObject({ ok: false, reason: expect.stringContaining(file) });
    writeFileSync(path, bytes);
  }
});

test("a linked, non-file or empty module cannot start", () => {
  const path = join(root, deep);
  const original = tree.write("copy.ts", readFileSync(path, "utf8"));
  const refused = () => expect(inspectCandidate(root)).toMatchObject({ ok: false, reason: expect.stringContaining(deep) });
  rmSync(path);
  symlinkSync(original, path);
  refused();
  rmSync(path);
  mkdirSync(path);
  refused();
  rmSync(path, { recursive: true });
  writeFileSync(path, "");
  refused();
});

test("the CLI refuses an incomplete package and names the missing file", () => {
  const file = "skills/spec/crew-brief.md";
  rmSync(join(root, file));
  const missing = assetsFromCli();
  expect(missing.code).toBe(1);
  expect(missing.output).toContain(file);
});

test("workflow package needs every instruction even before a revision is known", () => {
  const intact = inspectCandidate(root);
  expect(intact.ok).toBe(true);
  for (const file of ["skills/spec/crew-brief.md", "skills/spec/legacy-layout.md",
    "skills/persona-council/references/design.md", "skills/persona-council/references/rank.md"]) {
    const path = join(root, file);
    const original = readFileSync(path);
    const refused = () => expect(inspectCandidate(root), file).toMatchObject({ ok: false, reason: expect.stringContaining(file) });
    rmSync(path);
    refused();
    writeFileSync(path, "  \n");
    refused();
    writeFileSync(path, original);
  }
  expect(inspectCandidate(root)).toEqual(intact);
});

test("workflow package rejects redirected discovery at the same version", () => {
  const intact = inspectCandidate(root);
  expect(intact.ok).toBe(true);
  for (const key of ["skills", "agents", "hooks", "source"]) {
    const file = join(root, ".claude-plugin", key === "source" ? "marketplace.json" : "plugin.json");
    const original = readFileSync(file);
    const data = JSON.parse(original.toString());
    if (key === "source") data.plugins[0].source = "../other";
    else data[key] = "./elsewhere";
    writeFileSync(file, JSON.stringify(data));
    expect(inspectCandidate(root), key).toMatchObject({ ok: false, reason: expect.stringContaining("discovery") });
    writeFileSync(file, original);
  }
  expect(inspectCandidate(root)).toEqual(intact);
});
