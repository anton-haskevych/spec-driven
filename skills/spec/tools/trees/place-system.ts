import { existsSync } from "node:fs";
import { join } from "node:path";
import { phaseActivity, type PhaseActivity } from "../board/activity";
import { joinedActivity } from "../board/joined-activity";
import { repoName } from "../board/load";
import { heldClaims } from "../claims/held";
import { claimsHere } from "../claims/on-this-computer";
import { gitAt, gitCommonDir, gitFailureReason } from "../core/git";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import { defaultBranch, type Runner } from "../core/run";
import { writeRefusal } from "../runtime/write-guard";
import { ownerOf } from "../core/people";
import { resolveSpec } from "../core/spec-folders";
import { readSpecFields } from "../graph/spec-fields";
import { loadMainline, type Mainline } from "../mainline/load";
import { loadSettings } from "../playbook/settings";
import { loadLiveSessions } from "../sessions/live";
import { ownSessionId } from "../sessions/own";
import { psProcStarts } from "../sessions/proc-starts";
import { readShared } from "../sync/shared";
import { canonicalPath, loadWorkspaces, type Workspace } from "../workspaces/list";
import { workspaceStates } from "../workspaces/views";
import { specLayout } from "../pr/groups";
import { pinBranch } from "../publish/snapshot";
import { addTree } from "./acquire";
import { keepFolder } from "./folder-turn";
import { bringForward } from "./freshness";
import { treeRoot } from "./local-settings";
import type { TreeName } from "./naming";
import { openInBoth } from "./open-sessions";
import { copyIncludedFiles } from "./setup";
import { hasUncommittedChanges } from "./uncommitted";
import { PLACE_FETCH_TIMEOUT_MS, type PlaceDeps, type Placement, type PlacementDeps, type PlaceWorld } from "./place";

export function treeWriterRefusal(projectDir: string, runner: Runner): string | undefined {
  const refusal = writeRefusal(projectDir, runner);
  return refusal && "writer protection: " + refusal;
}

export function placeDepsFor(projectDir: string, deps: PlaceDeps): PlacementDeps {
  return {
    loadWorld: (spec) => loadPlaceWorld(projectDir, spec, deps),
    addTree: (name, base, world) => addPlacedTree(projectDir, name, base, world, deps),
    hasUncommittedChanges: (path) => hasUncommittedChanges(path, deps.runner),
    keepFolder: (path) => existsSync(path) ? keepFolder(path) : "it was just removed. Try again in a moment",
    fetchPublished: (branch) => pinBranch(gitAt(projectDir, deps.runner), branch, async (args) => {
      const result = await deps.asyncRunner.run(["git", ...args], { ...NETWORK, cwd: projectDir });
      return result.code === 0 ? { ok: true, value: result.stdout.trim() } : { ok: false, reason: gitFailureReason(result.stderr) || "git " + args[0] + " exit " + result.code };
    }),
    bringForward: (folder, published, stay) => bringForward(folder, published, () => treeWriterRefusal(projectDir, deps.runner) ?? stay(), deps.runner),
  };
}

async function addPlacedTree(projectDir: string, name: TreeName, base: string, world: PlaceWorld, deps: PlaceDeps): Promise<Result<Placement>> {
  const git = gitAt(projectDir, deps.runner);
  const commonDir = gitCommonDir(git);
  if (!commonDir.ok) return commonDir;
  const defaultRoot = join(deps.home, "claude-worktrees", repoName(commonDir.value));
  const root = treeRoot(commonDir.value, world.worktrees, { defaultRoot, home: deps.home });
  if (!root.ok) return root;
  const added = await addTree(git, name, root.value.root, {
    cwd: projectDir, runner: deps.asyncRunner, base, fetchTimeoutMs: PLACE_FETCH_TIMEOUT_MS, beforeAdd: () => treeWriterRefusal(projectDir, deps.runner),
  });
  if (!added.ok) return added;
  const { kind: how, path, offline, freshness } = added.value;
  const main = world.worktrees.find((worktree) => worktree.isMain)?.path ?? projectDir;
  const bootstrap = loadSettings(projectDir).gates.bootstrap;
  const notice = root.value.notice;
  return {
    ok: true,
    value: {
      kind: "added",
      branch: name.branch,
      // As Git lists it, so a claim taken there names the same folder.
      path: canonicalPath(path),
      how,
      setup: copyIncludedFiles(deps.runner, main, path),
      ...(offline ? { offline } : {}),
      ...(freshness ? { freshness } : {}),
      ...(bootstrap ? { bootstrap } : {}),
      ...(notice ? { rootNotice: notice } : {}),
    },
  };
}

async function loadPlaceWorld(projectDir: string, spec: string, deps: PlaceDeps): Promise<Result<PlaceWorld>> {
  const git = gitAt(projectDir, deps.runner);
  const branch = defaultBranch(projectDir, deps.runner);
  if (!branch) return { ok: false, reason: "no default branch (origin/HEAD is unset and gh did not answer)" };
  const worktrees = loadWorkspaces(git);
  if (!worktrees.ok) return worktrees;
  const shared = readShared(git);
  const main = loadMainline(git, branch, { from: "hub", timeoutMs: PLACE_FETCH_TIMEOUT_MS, now: new Date(), ...(shared && { shared }) });
  if (!main.ok) return main;
  const refusal = treeWriterRefusal(projectDir, deps.runner);
  if (refusal) return { ok: false, reason: refusal };
  const { nodes, states, plans } = main.value;
  const own = resolveSpec(projectDir, spec);
  const views = [states.get(spec), typeof own === "string" ? undefined : plans.state(own)].filter((view) => view !== undefined);
  if (views.length === 0) return { ok: false, reason: typeof own === "string" ? own : `no spec named ${spec}` };
  const baseMeta = nodes.get(spec)?.meta;
  const owner = baseMeta ? ownerOf(baseMeta) : typeof own === "string" ? undefined : ownerOf(readSpecFields(own.dir, plans.fields(spec)).meta);
  const common = gitCommonDir(git), here = claimsHere(git);
  if (!common.ok) return common;
  const evidence = here.ok ? await deps.evidence?.(common.value, here.value) : undefined;
  const { endedWorkers } = deps;
  const ended = endedWorkers && ((phase: string, tree: string) => endedWorkers(common.value, { spec, phase }, tree));
  const self = ownSessionId(deps.env);
  const codex = await deps.codexSessions?.();
  const occupants = () => {
    const sessions = openInBoth(loadLiveSessions(deps.claudeHome, psProcStarts(deps.runner), self), codex, self);
    return { sessions, claims: heldClaims(git, { own: self, sessions, baseStates: states, worktrees, evidence }) };
  };
  const startingWorker = (tree: string) => deps.startingWorker?.(common.value, tree);
  const layout = views[0] && specLayout(views[0], nodes.get(spec)?.specBranch);
  return {
    ok: true,
    value: { ownSessionId: self, defaultBranch: branch, worktrees: worktrees.value, ...occupants(), occupants, startingWorker, activity: activityOn(spec, main.value, worktrees.value, branch), views, ...(ended && { ended }), ...(layout ? { layout } : {}), ...(owner === undefined ? {} : { owner }) },
  };
}

// Where somebody is at work on the spec. A plan in files is read in every folder as it is now: a tick that is missed here
// would get the same phase a second folder.
function activityOn(spec: string, { plans, states }: Mainline, worktrees: readonly Workspace[], defaultBranch: string): Map<string, PhaseActivity> {
  const joined = plans.joined(spec);
  if (joined) return joinedActivity([joined], worktrees, plans.prs, defaultBranch);
  const everywhere = worktrees.filter(({ prunable }) => !prunable).map((workspace) => ({ workspace, specs: [spec] }));
  return phaseActivity(states, workspaceStates(everywhere, () => true));
}
