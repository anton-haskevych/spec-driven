import { Lang, parse } from "@ast-grep/napi";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { LOCK } from "./debt-check";
import { lockPath, parseLock } from "./debt-lock";
import { closure, indexSources, type Source } from "./debt-scan-imports";
import { bindingsOf, callee, literal, resolve } from "./debt-scan-syntax";

const MAX_FILES = 8;
const guards = "skills/spec/tools/tests/real-git/";

function runtimeDependencies(path: string, file: Source): boolean {
  const lang = path.endsWith(".tsx") ? Lang.Tsx : /\.([cm]?js|jsx)$/.test(path) ? Lang.JavaScript : Lang.TypeScript;
  const root = parse(lang, file.text).root();
  if (root.find({ rule: { kind: "ERROR" } })) return true;
  const bindings = bindingsOf(root.findAll({ rule: { kind: "import_statement" } }),
    root.findAll({ rule: { kind: "variable_declarator" } }), file);
  return root.findAll({ rule: { kind: "call_expression" } }).some(call => {
    const fn = call.field("function");
    const name = resolve(callee(fn), bindings, call).name;
    if (fn?.is("import") || name === "require") {
      const arg = call.field("arguments")?.namedChildren().find(node => !node.is("comment"));
      const target = literal(arg);
      return target === undefined || (target.startsWith(".") && !file.imports.has(target));
    }
    return name === "require.resolve" || /^(?:Bun\.)?spawn(?:Sync)?$/.test(name)
      || /^child_process\.(?:spawn|spawnSync|exec|execSync|execFile|execFileSync|fork)$/.test(name);
  });
}

export function selectFeedback(root: string, before: unknown, current: Record<string, string>) {
  if (!isRecord(before) || Object.values(before).some(value => typeof value !== "string"))
    return { reason: "No passing baseline" };
  const deleted = Object.keys(before).find(path => !Object.hasOwn(current, path));
  if (deleted) return { reason: "Removed or renamed input " + deleted };
  const changed = Object.keys(current).filter(path => before[path] !== current[path]);
  if (changed.length === 0) return { reason: "No changed inputs" };
  const broad = changed.find(path => !/\.[cm]?[jt]sx?$/.test(path));
  if (broad) return { reason: "Configuration or asset change " + broad };

  const index = indexSources(root);
  const unknown = changed.filter(path => {
    const file = index.files.get(path);
    return path.startsWith(guards) || !file || file.invalid || index.unresolved.has(path) || runtimeDependencies(path, file);
  });
  const reached = new Set<string>();
  const untested = changed.filter(path => {
    const related = closure([path], index.reverse).filter(file => index.tests.has(file));
    for (const file of related) reached.add(file);
    return !related.length;
  });
  const git = [...reached].filter(path => path.endsWith(".git.test.ts"));
  const fast = [...reached].filter(path => !path.endsWith(".git.test.ts"));
  if (fast.length > MAX_FILES) {
    const expensive = new Set(parseLock(readFileSync(join(root, LOCK), "utf8")).entries.map(row => lockPath(row.key)));
    const direct = new Set(changed.flatMap(path => [...index.reverse.get(path) ?? []]));
    const rank = (path: string) => changed.includes(path) ? 0 : (direct.has(path) ? 1 : 3) + Number(expensive.has(path));
    fast.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  }
  return { changed, selected: fast.slice(0, MAX_FILES), deferred: fast.slice(MAX_FILES), git, untested, unknown };
}
