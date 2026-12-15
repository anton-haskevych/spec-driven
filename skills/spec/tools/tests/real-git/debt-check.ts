import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { checkCurrent, checkLock, debtLock, parseLock } from "./debt-lock";
import { scanAffected, scanDebt } from "./debt-scan";

const GUARDS = "skills/spec/tools/tests/real-git/";
export const LOCK = GUARDS + "test-debt.lock.json";

function readLock(root: string) {
  return parseLock(readFileSync(join(root, LOCK), "utf8"));
}

// CI checks out exactly the event's target SHA. Only a pre-adoption tree can
// lack the lock. In that case measure the untouched target with today's rules.
export function checkTarget(root: string, target: string) {
  if (realpathSync(root) === realpathSync(target)) throw Error("Cannot use the candidate as its own target");
  const proposed = readLock(root);
  const adopting = !existsSync(join(target, LOCK));
  if (adopting && (existsSync(join(target, GUARDS, "debt-check.ts"))
    || !existsSync(join(target, "skills/spec/tools/tests/real-git-allowlist.test.ts"))))
    throw Error("Missing trusted test debt lock or unrecognized target");
  const base = adopting ? debtLock(scanDebt(target)) : readLock(target);
  const findings = scanDebt(root);
  return { findings, errors: checkLock(findings, proposed, base), adopting };
}

// Local checks must be Git-free. Store only content digests after S = L passes.
// No cached decision or candidate lock ever authorizes growth in CI.
function snapshot(root: string) {
  const paths = new Bun.Glob("skills/**/*.{ts,tsx,js,jsx,mts,cts,mjs,cjs,json}").scanSync({ cwd: root });
  const inputs = [...paths, "bun.lock", "tsconfig.json", "bunfig.toml", "package.json"];
  const entries = inputs.map(path => [path, existsSync(join(root, path))
    ? Bun.CryptoHasher.hash("sha256", readFileSync(join(root, path)), "hex") : "absent"] as const);
  return Object.fromEntries([...entries, ["bun", Bun.revision]]);
}

function changedPaths(cache: string, current: Record<string, string>): string[] | undefined {
  if (!existsSync(cache)) return;
  const previous = parseJson(readFileSync(cache, "utf8"));
  if (!isRecord(previous) || Object.keys(previous).length !== Object.keys(current).length) return;
  const changed: string[] = [];
  for (const [path, digest] of Object.entries(current)) {
    if (!Object.hasOwn(previous, path)) return; // additions, deletions or ambiguous remaps
    if (previous[path] === digest) continue;
    if (!path.startsWith("skills/") || path.startsWith(GUARDS) || path.endsWith(".json")) return;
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
  const scope = paths ? scanAffected(root, paths) : { paths: undefined, findings: scanDebt(root) };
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
  const { adopting, findings, errors } = checkTarget(process.cwd(), target);
  const count = findings.filter(finding => finding.blocking).length;
  console.log(`Test debt (${adopting ? "first adoption" : "trusted lock"}): ${count} locked, ${findings.length - count} advisory, ${Math.round(performance.now() - start)}ms`);
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  }
}
