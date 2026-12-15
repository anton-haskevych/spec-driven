import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { LOCK } from "./debt-check";
import { lockPath, parseLock } from "./debt-lock";
import { closure, indexSources } from "./debt-scan-imports";

const MAX_FILES = 8;
const guards = "skills/spec/tools/tests/real-git/";

export function selectFeedback(root: string, before: unknown, current: Record<string, string>) {
  if (!isRecord(before) || Object.values(before).some(value => typeof value !== "string"))
    return { reason: "No passing baseline" };
  const deleted = Object.keys(before).find(path => !Object.hasOwn(current, path));
  if (deleted) return { reason: "Removed or renamed input " + deleted };
  const changed = Object.keys(current).filter(path => before[path] !== current[path]);
  if (changed.length === 0) return { reason: "No changed inputs" };
  const broad = changed.find(path => !path.startsWith("skills/") || path.startsWith(guards) || !/\.[cm]?[jt]sx?$/.test(path));
  if (broad) return { reason: "Guard, configuration or asset change " + broad };

  const index = indexSources(root);
  const unknown = changed.find(path => {
    const file = index.files.get(path);
    return !file || file.invalid || index.unresolved.has(path) || /\b(?:import|require)\s*\(\s*[^"'\s]/.test(file.text);
  });
  if (unknown) return { reason: "Unknown dependencies for " + unknown };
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
  return { changed, selected: fast.slice(0, MAX_FILES), deferred: fast.slice(MAX_FILES), git, untested };
}
