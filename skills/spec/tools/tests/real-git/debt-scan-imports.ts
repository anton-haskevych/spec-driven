import { readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { testFilesUnder } from "./scan";

const code = /\.[cm]?[jt]sx?$/;
const frozen = "/tests/fixtures/runtime-2.51.0/";
const loaders = {
  ts: new Bun.Transpiler({ loader: "ts" }), tsx: new Bun.Transpiler({ loader: "tsx" }),
  js: new Bun.Transpiler({ loader: "js" }), jsx: new Bun.Transpiler({ loader: "jsx" }),
};

export interface Source {
  text: string;
  imports: Map<string, string>;
  invalid: boolean;
}

export function closure(start: string[], edges: Map<string, Set<string>>) {
  const seen = new Set(start);
  for (const path of seen) for (const next of edges.get(path) ?? []) seen.add(next);
  return [...seen].sort();
}

// Collect fixtures independently of imports. A subprocess may be their only caller.
// Index production imports for affected-test selection, without charging product code
// (e.g. the real Git adapter) as test setup.
export function indexSources(directory: string) {
  const root = realpathSync(directory);
  const tests = new Set(testFilesUnder(join(root, "skills")).map(file => relative(root, file)));
  const files = new Map<string, Source>();
  const forward = new Map<string, Set<string>>();
  const reverse = new Map<string, Set<string>>();
  const targets = new Set<string>(tests);
  for (const path of new Bun.Glob("skills/**/*").scanSync({ cwd: root, onlyFiles: true })) {
    if (!code.test(path) || path.includes(frozen) || path.includes("/node_modules/")) continue;
    if (/\/(tests|fixtures)\//.test(path)) targets.add(path);
    const text = readFileSync(join(root, path), "utf8").replace(/^#!.*/, "");
    const loader = path.endsWith(".tsx") ? loaders.tsx : path.endsWith(".jsx") ? loaders.jsx
      : path.endsWith("js") ? loaders.js : loaders.ts;
    const source: Source = { text, imports: new Map(), invalid: false };
    files.set(path, source);
    let imports;
    try {
      imports = loader.scanImports(text);
    } catch {
      source.invalid = true;
      continue;
    }
    const from = dirname(join(root, path));
    const dependencies = new Set<string>();
    forward.set(path, dependencies);
    for (const { path: specifier } of imports) {
      if (!specifier.startsWith(".")) continue;
      let file;
      try {
        file = relative(root, Bun.resolveSync(specifier, from));
      } catch {
        // Some fixture programs deliberately refer to files populated by their harness.
        continue;
      }
      if (!file.startsWith("skills/") || !code.test(file) || file.includes(frozen)) continue;
      source.imports.set(specifier, file);
      dependencies.add(file);
      if (!reverse.has(file)) reverse.set(file, new Set());
      reverse.get(file)!.add(path);
    }
  }
  return { files, targets, tests, forward, reverse };
}
