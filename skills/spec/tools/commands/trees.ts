import { counted } from "../core/counted";
import { claimEvidence } from "../crew/claim-evidence";
import { endedWorkers } from "../crew/closed-work";
import { workerSentTo } from "../crew/sent-worker";
import { closedLaunches } from "../crew/gather-liveness";
import { systemCrewDeps } from "../crew/deps";
import { workerHosts } from "./crew/worker-hosts";
import { autoPruneSpec } from "../crew/spec-scope";
import { callerContext } from "../runtime/caller-context";
import { homedir } from "node:os";
import { gitAt, stateDir } from "../core/git";
import type { Result } from "../core/result";
import { freshnessLine } from "../trees/freshness";
import { placeTree, type PlaceDeps, type Placement } from "../trees/place";
import { pruneGuard } from "../trees/prune-guard";
import { placeDepsFor } from "../trees/place-system";
import { applyPrune, findPrunable } from "../trees/prune";
import { backgroundPruneArgv, beginPruneRun, detachedSpawner, pruneRunRefusal, recordPruneRun, startBackgroundPrune, type Spawner } from "../trees/prune-background";
import { renderPruneApplied, renderPruneList, renderPruneSummaryLine } from "../trees/prune-render";
import { systemAsyncRunner, systemRunner } from "../core/run";
import { defaultClaudeHome } from "../sessions/live";

export const TREES_USAGE = "trees place <spec> <phase> [--json] | trees prune [--apply | --auto [--wait] --spec <spec>]";

const JSON_FLAG = "--json";
const APPLY_FLAG = "--apply";
const AUTO_FLAG = "--auto";
const WAIT_FLAG = "--wait";
const PRUNE_FLAGS = new Set([APPLY_FLAG, AUTO_FLAG, WAIT_FLAG]);

export type TreesDeps = PlaceDeps & { spawner?: Spawner; assigned?: string };

export function systemPlaceDeps(): PlaceDeps {
  return { runner: systemRunner, asyncRunner: systemAsyncRunner, claudeHome: defaultClaudeHome(), env: process.env, home: homedir(),
    evidence: (commonDir, claims) => claimEvidence(systemCrewDeps(workerHosts), commonDir, claims),
    endedWorkers: (commonDir, work, tree) => endedWorkers(closedLaunches(commonDir), work, tree),
    startingWorker: (commonDir, tree) => workerSentTo(systemCrewDeps(workerHosts), commonDir, tree) };
}

export async function treesCommand(projectDir: string, args: readonly string[], deps: TreesDeps = systemPlaceDeps()): Promise<string> {
  if (args[0] === "prune") return pruneCommand(projectDir, args.slice(1), deps);
  const json = args.includes(JSON_FLAG);
  const [action, spec, phase, ...extra] = args.filter((arg) => arg !== JSON_FLAG);
  if (action !== "place" || !spec || !phase || extra.length > 0) return `usage: ${TREES_USAGE}`;
  const placed = await placeTree({ spec, phase, assigned: deps.assigned }, placeDepsFor(projectDir, deps));
  if (json) return JSON.stringify(placed.ok ? { placement: placed.value } : { placement: null, error: placed.reason }, null, 2);
  return renderPlacement(placed);
}

async function pruneCommand(projectDir: string, args: readonly string[], deps: TreesDeps): Promise<string> {
  const auto = args.includes(AUTO_FLAG);
  const spec = autoPruneSpec(["prune", ...args]);
  if (auto ? !spec : args.some(arg => !PRUNE_FLAGS.has(arg))) return `usage: ${TREES_USAGE}`;
  const runDir = spec ? stateDir(gitAt(projectDir, deps.runner), "prune", spec) : undefined;
  if (runDir && !runDir.ok) return `trees: ${runDir.reason}`;
  if (runDir && spec && !args.includes(WAIT_FLAG)) return startBackgroundPrune(projectDir, runDir.value, deps.spawner ?? detachedSpawner, backgroundPruneArgv(spec));
  const run = runDir && beginPruneRun(runDir.value, deps.env.SPEC_PRUNE_TOKEN);
  if (run && !run.ok) return run.reason;
  const finish = (line: string) => run ? recordPruneRun(run.value, line) : line;
  const found = await findPrunable(projectDir, deps, spec);
  if (!found.ok) return finish(`trees: ${found.reason}`);
  const report = found.value;
  if (!auto && !args.includes(APPLY_FLAG)) return renderPruneList(report);
  try { await callerContext()?.refresh?.(); }
  catch { return finish("trees: active session refresh failed, no trees removed"); }
  const guard = pruneGuard(projectDir, deps);
  const outcomes = applyPrune(gitAt(projectDir, deps.runner), report.candidates, (candidate, action) =>
    guard(candidate, action) ?? (run && pruneRunRefusal(run.value)));
  return run ? finish(renderPruneSummaryLine(outcomes, report)) : renderPruneApplied(outcomes, report);
}

export function renderPlacement(placed: Result<Placement>): string {
  if (!placed.ok) return `trees: ${placed.reason}`;
  const placement = placed.value;
  if (placement.kind === "busy") return `trees: ${placement.path} is busy, ${placement.holder}; not placed`;
  const lines = placement.rootNotice ? [placement.rootNotice] : [];
  const stale = freshnessLine(placement.freshness, placement.branch);
  if (placement.kind === "found") {
    const moved = placement.freshness?.kind === "moved" ? ` · brought up to date (+${counted(placement.freshness.commits, "commit")})` : "";
    return [...lines, `Tree: ${placement.path} · ${placement.branch} · existing${moved}`, ...(stale ? [stale] : [])].join("\n");
  }
  lines.push(`Tree: ${placement.path} · ${placement.branch} · ${HOW[placement.how]}${placement.offline ? ` (offline: ${placement.offline})` : ""}`);
  if (stale) lines.push(stale);
  if (placement.setup.copied.length > 0) lines.push(`Copied: ${placement.setup.copied.join(", ")}`);
  if (placement.setup.failed) lines.push(`Setup failed: ${placement.setup.failed}. The tree is kept; fix it there.`);
  if (placement.bootstrap) lines.push(`Fresh tree: work through gate ${placement.bootstrap} (spec.ts gates --name ${placement.bootstrap}) before coding.`);
  return lines.join("\n");
}

const HOW: Record<Extract<Placement, { kind: "added" }>["how"], string> = {
  created: "new branch from origin",
  "took-over": "took over the branch from origin",
  "reused-branch": "new tree on the existing local branch",
};
