import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { inspectCandidate } from "../runtime/codex/candidate";
import knip from "../../../../knip.jsonc";
import { importedFiles } from "../runtime/codex/package-imports";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { createTree, type Tree } from "./tree";

const source = join(import.meta.dir, "../../../..");
const entry = "skills/spec/tools/codex.ts";
const recovery = "skills/spec/tools/runtime/codex/native-rebind.ts";

const tools = "skills/spec/tools/";
const hooks = ["hooks/hooks.json", "codex-hooks/hooks.json", "skills/spec/SKILL.md"].flatMap(file =>
  [...readFileSync(join(source, file), "utf8").matchAll(/tools\/(hooks\/[\w-]+)\.ts/g)].map(match => match[1]!));
const entries = ["spec", "codex", "runtime/codex/record-status", "commands/crew/coordinator-main", ...new Set(hooks)]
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
  // What only the scan reaches is imported for its types. Code there would never run.
  expect([...reached].filter(file => !graph.has(file) && !onlyTypes(file))).toEqual([]);
});

let tree: Tree;
let root: string;
beforeEach(() => {
  tree = createTree("recovery-assets-");
  root = realpathSync(tree.root);
  copyCandidateFiles(root, { includeTests: false });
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

test("startup names any missing module without running it", () => {
  const module = tools + "core/json.ts";
  const lazy = join(root, recovery);
  writeFileSync(lazy, 'throw Error("unexpected recovery import");\n' + readFileSync(lazy, "utf8"));
  expect(cli("--assets").code).toBe(0);
  for (const file of [recovery, tools + "core/env.ts", module]) {
    const path = join(root, file);
    const bytes = readFileSync(path);
    rmSync(path);
    expect(inspectCandidate(root), file).toMatchObject({ ok: false, reason: expect.stringContaining(file) });
    writeFileSync(path, bytes);
  }
  rmSync(lazy);
  for (const args of [["--assets"], ["--recover-writers", "rebind"], ["--recover-writers", "rollback", "--reply"]]) {
    const result = cli(...args);
    expect(result.code).toBe(1);
    expect(result.output).toContain(recovery);
    expect(result.output).toContain("fresh session");
  }
});

test("a linked, non-file or empty module cannot start", () => {
  const path = join(root, recovery);
  const original = tree.write("copy.ts", readFileSync(path, "utf8"));
  const refused = () => expect(inspectCandidate(root)).toMatchObject({ ok: false, reason: expect.stringContaining(recovery) });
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
