import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { checkCurrent, checkLock, debtLock, lockPath, parseLock, type DebtLock } from "./debt-lock";
import { scanAffected, scanDebt } from "./debt-scan";
import { snapshot } from "./test-inputs";

const GUARDS = "skills/spec/tools/tests/real-git/";
export const LOCK = GUARDS + "test-debt.lock.json";

function readLock(root: string) {
  return parseLock(readFileSync(join(root, LOCK), "utf8"));
}

// These reviewed reductions expire with the first lock. The recovery
// matrix lost three child launches and the review fixture takes a smaller package.
function adoptionLock(target: string, proposed: DebtLock) {
  const file = "skills/spec/tools/tests/codex-recovery-assets.test.ts";
  const loop = 'cli(... args) in for ( const args of [ [ "--assets" ] , [ "--recover-wri…';
  const matrix = JSON.stringify(["helper", file, 'test.each "startup names the missing recovery asset %s"', loop + "aa0437a77573dee04d40e5dc"]);
  const single = JSON.stringify(["helper", file, 'test "startup names the missing recovery asset"', loop + "4e9a2edc89ab64a0f59ff6bf"]);
  const review = (operation: string) => JSON.stringify(["helper", "skills/spec/tools/tests/managed-review-origin-fixture.ts", "managedResult", operation]);
  const full = review("resultFixture(cwd,runner,head,{ plans , commands })");
  const scoped = review("resultFixture(cwd,runner,head,{ plans , commands , root : tree . reviewRoot })");
  // The native recovery fixture activates both writers. The dedicated host
  // restart caller retains the full refusal matrix and post-activation replay.
  const restart = (mode: string) => JSON.stringify(["restart", "skills/spec/tools/tests/native-claim-recovery-fixture.ts",
    "checkNativeRecovery", `checkInstalledRestart(pilot,home,assets,"${mode}")`]);
  const delegate = (input: string) => JSON.stringify(["helper", "skills/spec/tools/tests/installed-restart-fixture.ts",
    "checkInstalledRestart", `checkHostRestart(${input})`]);
  const moves = [
    [matrix, single], [full, scoped], [restart("host"), restart("activate")],
    [delegate("{ cwd , home , bin , sessionId , sessionPath , session , replies , alias , codexRoot }"), delegate("host,runtime")],
  ] as const;
  const sites = scanDebt(target);
  for (const [from, to] of moves) {
    const [site, duplicate] = sites.filter(row => row.key === from);
    if (site && !duplicate && !sites.some(row => row.key === to) && !proposed.entries.some(row => row.key === from)
      && proposed.entries.some(row => row.key === to && row.count === 1)) site.key = to;
  }
  return debtLock(sites);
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
  const base = adopting ? adoptionLock(target, proposed) : readLock(target);
  const findings = scanDebt(root);
  return { findings, errors: checkLock(findings, proposed, base), adopting };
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
  if (paths?.length === 0) return { paths, errors: [], inputs: current };
  const proposed = readLock(root);
  const scope = paths ? scanAffected(root, paths, proposed.entries.map(row => lockPath(row.key))) : { paths: undefined, findings: scanDebt(root) };
  const errors = checkCurrent(scope.findings, proposed, scope.paths);
  if (!errors.length) {
    mkdirSync(dirname(cache), { recursive: true });
    writeFileSync(cache, JSON.stringify(current));
  }
  return { paths: scope.paths, errors, inputs: current };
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
