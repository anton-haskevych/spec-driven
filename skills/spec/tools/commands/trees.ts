import { claimEvidence } from "../crew/claim-evidence";
import { endedWorkers } from "../crew/closed-work";
import { workerSentTo } from "../crew/at-work";
import { workersOf } from "../crew/read-workers";
import { systemCrewDeps } from "../crew/deps";
import { overseerChat, workerHosts } from "./crew/worker-hosts";
import { mayMissSessions, ownSessionId } from "../sessions/own";
import { homedir } from "node:os";
import { gitAt, stateDir } from "../core/git";
import { SPEC_NAME } from "../core/spec-folders";
import { placeTree, type PlaceDeps } from "../trees/place";
import { pruneGuard } from "../trees/prune-guard";
import { renderPlacement } from "../trees/render-placement";
import { placeDepsFor } from "../trees/place-system";
import { removeTurn } from "../trees/folder-turn";
import { EVERY_SPEC } from "../trees/sweep";
import { findPrunable, type PruneScope } from "../trees/prune";
import { applyPrune } from "../trees/remove-trees";
import { backgroundPruneArgv, beginPruneRun, detachedSpawner, pruneRunRefusal, recordPruneRun, startBackgroundPrune, type Spawner } from "../trees/prune-background";
import { renderPruneApplied, renderPruneList, renderPruneSummaryLine } from "../trees/prune-render";
import { systemAsyncRunner, systemRunner } from "../core/run";
import { defaultClaudeHome } from "../sessions/live";
import { keptFolders, noteKept } from "../workspaces/kept-folders";
import { isFresh } from "../workspaces/kept-folders-rules";

export const TREES_USAGE = "trees place <spec> <phase> [--json] | trees prune [--apply | --auto [--wait] [--spec <spec>]]";

const JSON_FLAG = "--json";
const APPLY_FLAG = "--apply";
const AUTO_FLAG = "--auto";
const WAIT_FLAG = "--wait";
const PRUNE_FLAGS = new Set([APPLY_FLAG, AUTO_FLAG, WAIT_FLAG]);

export type TreesDeps = PlaceDeps & { spawner?: Spawner; assigned?: string; hasClaimed?: boolean };

export function systemPlaceDeps(): PlaceDeps {
  return { codexSessions: workerHosts.codex.openSessions, runner: systemRunner, asyncRunner: systemAsyncRunner, claudeHome: defaultClaudeHome(), env: process.env, home: homedir(),
    evidence: (commonDir, claims) => claimEvidence(systemCrewDeps(workerHosts, overseerChat), commonDir, claims),
    endedWorkers: (commonDir, work, tree) => endedWorkers(workersOf(commonDir), work, tree),
    startingWorker: (commonDir, tree) => workerSentTo(workersOf(commonDir), tree) };
}

export async function treesCommand(projectDir: string, args: readonly string[], deps: TreesDeps = systemPlaceDeps()): Promise<string> {
  if (args[0] === "prune") return pruneCommand(projectDir, args.slice(1), deps);
  const json = args.includes(JSON_FLAG);
  const [action, spec, phase, ...extra] = args.filter((arg) => arg !== JSON_FLAG);
  if (action !== "place" || !spec || !phase || extra.length > 0) return `usage: ${TREES_USAGE}`;
  const placed = await placeTree({ spec, phase, assigned: deps.assigned, hasClaimed: deps.hasClaimed }, placeDepsFor(projectDir, deps));
  if (json) return JSON.stringify(placed.ok ? { placement: placed.value } : { placement: null, error: placed.reason }, null, 2);
  return renderPlacement(placed);
}

// The caller and the detached cleanup name the spec the same way.
function autoPruneScope([auto, ...rest]: readonly string[]): PruneScope | undefined {
  const [flag, spec, ...more] = rest[0] === WAIT_FLAG ? rest.slice(1) : rest;
  if (auto !== AUTO_FLAG || more.length) return undefined;
  if (flag === undefined) return {};
  return flag === "--spec" && spec && SPEC_NAME.test(spec) ? { spec } : undefined;
}

async function pruneCommand(projectDir: string, args: readonly string[], deps: TreesDeps): Promise<string> {
  const auto = args.includes(AUTO_FLAG);
  const scope = autoPruneScope(args);
  if (auto ? !scope : args.some(arg => !PRUNE_FLAGS.has(arg))) return `usage: ${TREES_USAGE}`;
  const runDir = scope ? stateDir(gitAt(projectDir, deps.runner), "prune", scope.spec ?? EVERY_SPEC) : undefined;
  if (runDir && !runDir.ok) return `trees: ${runDir.reason}`;
  // The process for the background is Claude's entry, and it would know nothing of who asked.
  if (runDir && scope && !args.includes(WAIT_FLAG) && !mayMissSessions(ownSessionId(deps.env))) return startBackgroundPrune(projectDir, runDir.value, deps.spawner ?? detachedSpawner, backgroundPruneArgv(scope.spec));
  const run = runDir && beginPruneRun(runDir.value, deps.env.SPEC_PRUNE_TOKEN);
  if (run && !run.ok) return run.reason;
  const finish = (line: string) => run ? recordPruneRun(run.value, line) : line;
  const found = await findPrunable(projectDir, deps, scope);
  if (!found.ok) return finish(`trees: ${found.reason}`);
  const report = found.value, git = gitAt(projectDir, deps.runner), kept = keptFolders(git);
  if (!auto && !args.includes(APPLY_FLAG)) return renderPruneList(report, kept);
  // Looking took a while, and somebody can have opened one meanwhile.
  const guard = pruneGuard(projectDir, deps, await deps.codexSessions?.());
  const outcomes = applyPrune(projectDir, deps.runner, report.candidates, {
    beforeChange: (candidate, action) => guard(candidate, action) ?? (run && pruneRunRefusal(run.value)),
    turnOn: removeTurn,
    known: ({ path, branch }) => auto ? kept.find((folder) => folder.path === path && folder.branch === branch && isFresh(folder, Date.now()))?.stays : undefined,
  });
  noteKept(git, outcomes.filter(({ stays, kept, isKnown }) => !isKnown && (stays || kept === undefined)), { isTold: !auto });
  return run ? finish(renderPruneSummaryLine(outcomes, report)) : renderPruneApplied(outcomes, report);
}
