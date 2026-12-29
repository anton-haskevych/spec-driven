import { readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

const COLLECTED = "**/*{.test,_test,.spec,_spec}.{ts,tsx,js,jsx,mts,cts,mjs,cjs}";
export const TEST_SUFFIX = /\.test\.ts$/;
const CODE_FILE = /\.[cm]?[jt]sx?$/;
const SHEBANG = /^#!.*/;
const loaders = {
  ts: new Bun.Transpiler({ loader: "ts" }), tsx: new Bun.Transpiler({ loader: "tsx" }),
  js: new Bun.Transpiler({ loader: "js" }), jsx: new Bun.Transpiler({ loader: "jsx" }),
};

export function importLoader(file: string) {
  return file.endsWith(".tsx") ? loaders.tsx : file.endsWith(".jsx") ? loaders.jsx
    : file.endsWith("js") ? loaders.js : loaders.ts;
}

export function testFilesUnder(dir: string): string[] {
  return [...new Bun.Glob(COLLECTED).scanSync({ cwd: dir })].filter((path) => !path.split("/").includes("fixtures")).map((path) => join(dir, path));
}

export interface ImportScanner {
  reaches(file: string, targets: readonly string[]): boolean;
}

export function runtimeImports(file: string, text = readFileSync(file, "utf8")) {
  const source = text.replace(SHEBANG, "");
  const loader = importLoader(file);
  return [...new Set([...loader.scanImports(source), ...loader.scan(source).imports].map(edge => edge.path))];
}

export function importScanner(projectRoot: string): ImportScanner {
  const root = realpathSync(projectRoot);
  const importsCache = new Map<string, string[]>();
  const canonical = new Map<string, string>();
  function targetPath(path: string) {
    const cached = canonical.get(path);
    if (cached) return cached;
    const resolved = realpathSync(path);
    canonical.set(path, resolved);
    return resolved;
  }

  const importsOf = (file: string): string[] => {
    const cached = importsCache.get(file);
    if (cached) return cached;
    const resolved = runtimeImports(file).flatMap(path => resolveInside(root, path, dirname(file)));
    importsCache.set(file, resolved);
    return resolved;
  };

  const graph = importGraph(importsOf);
  return {
    reaches: (entry, paths) => graph.reaches(realpathSync(entry), paths.map(targetPath)),
  };
}

export function importGraph(importsOf: (file: string) => readonly string[]): ImportScanner {
  let targets = new Set<string>();
  const misses = new Set<string>();
  return {
    reaches(file, paths) {
      const requested = new Set(paths);
      if (requested.size !== targets.size || !requested.isSubsetOf(targets)) {
        targets = requested;
        misses.clear();
      }
      if (misses.has(file)) return false;
      const seen = new Set<string>([file]);
      const queue = [file];
      for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
        for (const imported of importsOf(next)) {
          if (targets.has(imported)) return true;
          if (!seen.has(imported) && !misses.has(imported)) {
            seen.add(imported);
            queue.push(imported);
          }
        }
      }
      for (const visited of seen) misses.add(visited);
      return false;
    },
  };
}

function resolveInside(root: string, specifier: string, fromDir: string): string[] {
  try {
    const resolved = Bun.resolveSync(specifier, fromDir);
    return resolved.startsWith(`${root}/`) && !resolved.includes("/node_modules/") && CODE_FILE.test(resolved) ? [resolved] : [];
  } catch {
    return [];
  }
}
