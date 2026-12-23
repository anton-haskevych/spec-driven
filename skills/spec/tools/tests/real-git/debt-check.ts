import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { checkCurrent, checkLock, lockPath, parseLock } from "./debt-lock";
import { scanAffected, scanDebt } from "./debt-scan";
import { snapshot } from "./test-inputs";

const GUARDS = "skills/spec/tools/tests/real-git/";
export const LOCK = GUARDS + "test-debt.lock.json";

function readLock(root: string) {
  return parseLock(readFileSync(join(root, LOCK), "utf8"));
}

// CI extracts the lock from exactly the event's target commit.
export function checkTarget(root: string, target: string) {
  if (realpathSync(root) === realpathSync(target)) throw Error("Cannot use the candidate as its own target");
  const findings = scanDebt(root);
  return { findings, errors: checkLock(findings, readLock(root), readLock(target)) };
}

// Local checks must be Git-free. Store only content digests after S = L passes.
// No cached decision or candidate lock ever authorizes growth in CI.
function changedPaths(cache: string, current: Record<string, string>): string[] | undefined {
  if (!existsSync(cache)) return;
  const previous = parseJson(readFileSync(cache, "utf8"));
  if (!isRecord(previous) || Object.keys(previous).length !== Object.keys(current).length) return;
  const changed: string[] = [];
  for (const [path, digest] of Object.entries(current)) {
    if (!Object.hasOwn(previous, path)) return; // additions, deletions or ambiguous remaps
    if (previous[path] === digest) continue;
    if (!path.startsWith("skills/") || path.startsWith(GUARDS) || !/\.[cm]?[jt]sx?$/.test(path)) return;
    changed.push(path);
  }
  return changed;
}

export function checkLocal(root: string) {
  const cache = join(root, "node_modules/.cache/test-debt.json");
  const current = snapshot(root);
  const paths = changedPaths(cache, current);
  if (paths?.length === 0) return { paths, errors: [] };
  const proposed = readLock(root);
  const scope = paths ? scanAffected(root, paths, proposed.entries.map(row => lockPath(row.key))) : { paths: undefined, findings: scanDebt(root) };
  const errors = checkCurrent(scope.findings, proposed, scope.paths);
  if (!errors.length) {
    mkdirSync(dirname(cache), { recursive: true });
    writeFileSync(cache, JSON.stringify(current));
  }
  return { paths: scope.paths, errors };
}

if (import.meta.main) {
  const target = process.argv[2];
  if (!target) throw Error("Missing target checkout");
  const start = performance.now();
  const { findings, errors } = checkTarget(process.cwd(), target);
  const count = findings.filter(finding => finding.blocking).length;
  console.log(`Test debt: ${count} locked, ${findings.length - count} advisory, ${Math.round(performance.now() - start)}ms`);
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  }
}
