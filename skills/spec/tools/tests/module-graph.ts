import { runtimeImports } from "./real-git/scan";
import { Lang, parse, type SgNode } from "@ast-grep/napi";
import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

export const tools = join(import.meta.dir, "..");
export const files = (pattern: string) => [...new Bun.Glob(pattern).scanSync({ cwd: tools, absolute: true })];
export const extensions = "{ts,tsx,js,jsx,mts,mjs,cts,cjs}";

const dependencies = new Map<string, string[]>();

function dependenciesOf(file: string) {
  const paths = dependencies.get(file) ?? runtimeImports(file);
  dependencies.set(file, paths);
  return paths;
}

// Everything a file loads, also through other files. Type imports load nothing.
export function loadedBy(entry: string, first = dependenciesOf(entry)): { file: string; imports: string[] }[] {
  const loaded = new Map<string, string[]>();
  const next = [entry];
  for (let file = next.pop(); file !== undefined; file = next.pop()) {
    if (loaded.has(file)) continue;
    const imports = file === entry ? first : dependenciesOf(file);
    loaded.set(file, imports);
    next.push(...imports.filter((path) => path.startsWith(".")).map((path) => Bun.resolveSync(path, dirname(file!))));
  }
  return [...loaded].map(([file, imports]) => ({ file, imports }));
}

export const shipped = files("**/*." + extensions).filter((file) => !/^(tests|.*\/fixtures)\//.test(relative(tools, file)));
export const shippedAt = (path: RegExp) => shipped.filter((file) => path.test(relative(tools, file)));

export const pureRules = /(^|\/)(rules\/.+|rules|[^/]+-rules)\.\w+$|^(core\/phase-edges|plan\/(docs\/(new-tasks|preferred-groups)|revision\/approvals))\.ts$/;

const written = new Map<string, string[]>();

// Every import a file writes down, type imports too.
export function writtenImports(file: string): string[] {
  const known = written.get(file);
  if (known) return known;
  const root = parse(file.endsWith("x") ? Lang.Tsx : Lang.TypeScript, readFileSync(file, "utf8")).root();
  const literals = root.findAll({ rule: { kind: "string" } }).filter(moduleSpecifier).map((node) => node.text().slice(1, -1));
  const paths = [...new Set([...literals, ...dependenciesOf(file)])]
    .map((path) => path.startsWith(".") ? relative(tools, Bun.resolveSync(path, dirname(file))) : path);
  written.set(file, paths);
  return paths;
}

export function moduleSpecifier(node: SgNode): boolean {
  const parent = node.parent();
  if (parent?.field("source")?.id() === node.id()) return true;
  if (parent?.kind() !== "arguments") return false;
  const callee = parent.parent()?.field("function")?.text();
  return callee === "require" || callee === "import" || callee === "require.resolve" || callee === "import.meta.resolve";
}

type Zone = { from: string; except: string[] };

export function publicWorkflows() {
  const config = Bun.TOML.parse(readFileSync("bunfig.toml", "utf8")) as {
    lint: { rules: { "import/no-restricted-paths": [string, { zones: Zone[] }] } };
  };
  return config.lint.rules["import/no-restricted-paths"][1].zones.filter(zone => zone.except);
}
