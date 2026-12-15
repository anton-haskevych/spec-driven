import { readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { importLoader, testFilesUnder } from "./scan";

const code = /\.[cm]?[jt]sx?$/;
const frozen = "/tests/fixtures/runtime-2.51.0/";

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
  const unresolved = new Set<string>();
  const targets = new Set<string>(tests);
  for (const path of new Bun.Glob("skills/**/*").scanSync({ cwd: root, onlyFiles: true })) {
    if (!code.test(path) || path.includes(frozen) || path.includes("/node_modules/")) continue;
    if (/\/(tests|fixtures)\//.test(path)) targets.add(path);
    const text = readFileSync(join(root, path), "utf8").replace(/^#!.*/, "");
    const source: Source = { text, imports: new Map(), invalid: false };
    files.set(path, source);
    let imports;
    try {
      imports = importLoader(path).scanImports(text);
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
        unresolved.add(path);
        continue;
      }
      if (!file.startsWith("skills/") || !code.test(file) || file.includes(frozen)) continue;
      source.imports.set(specifier, file);
      dependencies.add(file);
      if (!reverse.has(file)) reverse.set(file, new Set());
      reverse.get(file)!.add(path);
    }
  }
  // A helper can live outside tests/. Follow its runtime imports, but stop at code
  // shared with production. Standalone commands and host adapters have external
  // callers even when the only imports visible in this tree are from tests.
  const reachable = new Set(closure([...targets], forward));
  const entries = [...files].filter(([path, source]) => !targets.has(path)
    && (!reachable.has(path) || /^skills\/spec\/tools\/runtime\/(?:codex|claude)\/[^/]+$/.test(path)
      || /^\s*if\s*\(import\.meta\.main\)/m.test(source.text))).map(([path]) => path);
  const product = new Set(closure(entries, forward));
  const support = [...reachable].filter(path => files.has(path) && !targets.has(path) && !product.has(path));
  for (const path of support) targets.add(path);
  return { files, targets, tests, forward, reverse, support, unresolved };
}
