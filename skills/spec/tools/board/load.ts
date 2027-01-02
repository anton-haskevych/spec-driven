import { inFlightOverlaps } from "../graph/overlap";
import { fileEvidence } from "../portfolio/cards";
import { loadBacklog } from "../backlog/items";
import { localGitReaders } from "../core/local-git";
import { planProblem } from "../plan/progress";
import { basename, dirname } from "node:path";
import { gitAt, runnerName, type Git } from "../core/git";
import type { Result } from "../core/result";
import type { AsyncRunner, Runner } from "../core/run";
import { knownDefaultBranch } from "../mainline/default-branch";
import type { SpecState } from "../core/spec-state";
import { loadMainline, type Mainline } from "../mainline/load";
import { fetchPrLists, type PrLists } from "../pr/gh-lists";
import type { PrDoc } from "../plan/docs/pr-doc";
import { linkedPrNumbers } from "../pr/resolve";
import { toPrRows, type PrRow } from "../pr/checks/rollup";
import { checkRules, type CheckRules } from "../pr/checks/verdict";
import { heldClaims, knownElsewhere } from "../claims/held";
import { withLeftWork } from "../claims/left-behind";
import type { StoredRuntimeClaimDeps } from "../claims/read-stored-runtime";
import { remoteDocuments } from "../claims/on-this-computer";
import { loadRuntimeBoardClaimInputs, type RuntimeBoardClaimInputs } from "./runtime-claim-inputs";
import { hostname } from "node:os";
import { lookAtFolders, type FolderLook, type ReadNow, type SeenSession } from "./folder-look";
import { startReads, type StartedReads } from "../workspaces/shared-look";
import { mainAhead } from "./main-ahead";
import { mainBehind } from "./main-behind";
import { readSessions, registeredSources, SESSION_KEPT_DAYS } from "../sessions/list";
import type { SessionDoc } from "../sessions/session-doc";
import type { PlanSource } from "../plan/read-plans";
import { recordViewOf, type ReadFrom } from "../record/read";
import { loadLiveSessions, type LiveSession } from "../sessions/live";
import { psProcStarts } from "../sessions/proc-starts";
import { readShared, type Shared, type SharedPulls } from "../sync/shared";
import { canonicalPath, loadWorkspaces, type Workspace } from "../workspaces/list";
import { loadWorkspaceViews } from "../workspaces/views";
import type { BoardInputs, WorkspaceView } from "./inputs";
import { stamp } from "./cells";
import { joinedActivity } from "./joined-activity";
import { isArchivedPr } from "../plan/pr-sync";
import { gitAncestry } from "../plan/git-ancestry";
import { gitMergeEvidence } from "../plan/merge-evidence";
import { unrecordedPrs } from "../plan/seen-prs";
import { docsOf, type AnySpec } from "../core/spec-docs";

export const FETCH_TIMEOUT_MS = 10_000;

// `local`: only what this clone has, and what is remembered of its folders. It asks no sessions and saves nothing.
// `names`: only what these specs need. `readNow`: which folders are read whatever is remembered of them. `onlyShows`: nobody
// starts work by it, so it takes the newest main that this clone has, and other folders as the process behind it left them.
export interface BoardRequest { local: boolean; ownSessionId?: string; names?: readonly string[]; readNow: ReadNow; onlyShows?: boolean }

export interface BoardRunners { runner: Runner; asyncRunner: AsyncRunner; claudeHome: string }

type ProjectInputs = Omit<BoardInputs, "sessions" | "claims" | "ownSessionId">;
export interface RuntimeBoardInputs extends ProjectInputs, RuntimeBoardClaimInputs { cloudPushes?: Shared["cloudPushes"]; cloudProviders?: Shared["cloudProviders"] }
export interface RuntimeBoardRunners extends Omit<StoredRuntimeClaimDeps, "readBaseStates" | "now" | "worktrees"> {
  asyncRunner: AsyncRunner;
}

type Lists = Result<PrLists> & { note?: string };

interface BoardBase {
  named: boolean;
  scanNames?: readonly string[];
  projectDir: string;
  git: Git;
  now: Date;
  mainline: Mainline;
  shared?: Shared;
  trees: readonly Workspace[];
  started: StartedReads | "all";
  // Absent: nobody asked for PRs.
  lists?: Promise<Lists>;
}

const LOCAL_LIVENESS: Result<LiveSession[]> = { ok: false, reason: "--local skips sessions" };

// Board.me: the configured git name, absent when git has none.
export function boardMe(projectDir: string, runner: Runner): string | undefined {
  const me = runnerName(gitAt(projectDir, runner));
  return me.ok ? me.value : undefined;
}

// `origin` asks the remote itself, for what is published by it.
// Only for showing.
interface RuntimeBoardRequest extends Omit<BoardRequest, "readNow"> { from?: "origin"; purpose?: "published-status" }

// A board shows what the hub has (sync/bring-up-to-date.ts refreshes it before) and writes nothing.
export async function loadRuntimeBoardInputs(
  projectDir: string, request: RuntimeBoardRequest, runners: RuntimeBoardRunners, now: Date = new Date(),
): Promise<Result<RuntimeBoardInputs>> {
  const { local } = request;
  const start = await loadBoardBase(projectDir, { ...request, readNow: "own", onlyShows: !request.from }, runners, now);
  if (!start.ok) return start;
  if (!request.from) runners = localGitReaders(runners);
  const { mainline, shared } = start.value;
  const { record } = mainline.plans;
  if (record.kind === "newer") return { ok: false, reason: `unsupported board layout ${record.layout}` };
  if (record.kind === "none" && record.problem) return { ok: false, reason: record.problem };
  const observed = await loadRuntimeBoardClaimInputs(projectDir, {
    runner: runners.runner,
    legacySource: runners.legacySource,
    localSources: local ? [] : [...registeredSources(record, now), ...(runners.localSources ?? [])],
    readers: local ? [] : runners.readers,
    // Without a hub nobody else's claims are known, and the board says so.
    remote: request.from ? runners.remote : shared && runners.remote && { ...runners.remote, known: remoteDocuments(shared.claims, runners.remote.legacySource) },
    worktrees: start.value.trees,
    readBaseStates: async () => ({ ok: true, value: mainline.states }),
    now: () => now.toISOString(),
  });
  if (!observed.ok) return observed;
  const { claimedWorktreePaths, snapshot } = observed.value;
  // An app that can't be asked shows by its document, or when its folder's turn comes.
  const seen = !snapshot.coverage.some(({ state }) => state !== "unavailable") ? undefined
    : snapshot.sessions.map(({ cwd, status, changedAt }) => ({ cwd, busy: status === "busy", at: Date.parse(changedAt) }));
  const folders = await foldersOf(start.value, claimedWorktreePaths, seen, runners.asyncRunner);
  if (!folders.ok) return folders;
  const project = await projectInputs(start.value, folders.value);
  if (local) {
    const states = [project, ...project.workspaces].flatMap(view => [...view.states.values()]);
    const problem = planProblem(project.plans, states.map(state => state.spec));
    if (problem) return { ok: false, reason: problem };
  }
  return { ok: true, value: { ...project, ...observed.value, ...(shared && { cloudPushes: shared.cloudPushes, cloudProviders: shared.cloudProviders }) } };
}

async function loadBoardBase(projectDir: string, { local, from: asked, purpose, names, readNow, onlyShows }: RuntimeBoardRequest & BoardRequest, { runner, asyncRunner }: Pick<RuntimeBoardRunners, "runner" | "asyncRunner">, now: Date): Promise<Result<BoardBase>> {
  const from: ReadFrom = local ? "clone" : asked ?? "hub";
  if (local) runner = localGitReaders({ runner, asyncRunner }).runner;
  const git = gitAt(projectDir, runner), branch = knownDefaultBranch(git);
  if (!branch) return { ok: false, reason: local ? "local board requires a cached origin/HEAD" : "no default branch yet (origin/HEAD is unset and nobody read origin)" };
  const trees = loadWorkspaces(git);
  if (!trees.ok) return trees;
  const started = readNow === "all" ? readNow : startReads({ git, asyncRunner: localGitReaders({ runner, asyncRunner }).asyncRunner, now: now.getTime(), trees: trees.value, saves: from === "hub",
    readsOwn: readNow === "own", ...((readNow === "own" || onlyShows) && { own: checkoutRoot(git, projectDir) }) });
  const shared = from === "hub" ? readShared(git) : undefined;
  const lists = local || purpose ? undefined : from === "hub" ? Promise.resolve(sharedLists(shared?.pulls)) : fetchPrLists(projectDir, asyncRunner);
  const mainline = loadMainline(git, branch, { timeoutMs: FETCH_TIMEOUT_MS, from, now, onlyShows, names: names?.length ? names : undefined, ...(shared && { shared }) });
  if (!mainline.ok) return mainline;
  // From here on a partial clone would fetch behind everybody's back.
  const { nodes } = mainline.value;
  const peers = new Set(nodes.keys());
  const scanNames = names && [...new Set(names.flatMap(name => [name, ...inFlightOverlaps(nodes, name, peers).map(o => o.other)]))];
  const reading = asked ? git : gitAt(projectDir, localGitReaders({ runner, asyncRunner }).runner);
  return { ok: true, value: { named: !!names?.length, scanNames, projectDir, git: reading, now, mainline: mainline.value, started, trees: trees.value, ...(shared && { shared }), ...(lists && { lists }) } };
}

// What GitHub said last stays good without a new answer. The board then says from when it is.
function sharedLists(pulls: SharedPulls | undefined): Lists {
  if (!pulls?.readAt) return { ok: false, reason: pulls?.problem ?? "GitHub wasn't asked yet" };
  const { readAt, problem, lists } = pulls;
  return { ok: true, value: lists, ...(problem !== undefined && { note: `as of ${stamp(new Date(readAt))}, because GitHub doesn't answer (${problem})` }) };
}

export async function loadBoardInputs(projectDir: string, request: BoardRequest, runners: BoardRunners, now: Date = new Date()): Promise<Result<BoardInputs>> {
  const start = await loadBoardBase(projectDir, request, runners, now);
  if (!start.ok) return start;
  const sessions = request.local ? "local" : loadLiveSessions(runners.claudeHome, psProcStarts(runners.runner), request.ownSessionId);
  const { asyncRunner } = localGitReaders(runners);
  const { git, shared, trees, mainline: { states } } = start.value;
  const local = withLeftWork(heldClaims(git, { own: request.ownSessionId, sessions: sessions === "local" ? LOCAL_LIVENESS : sessions, baseStates: states, worktrees: { ok: true, value: trees } }), localGitReaders(runners).runner);
  if (shared && !shared.claims.ok) return shared.claims;
  const known = shared?.claims.ok ? shared.claims.value : [];
  const forceLive = new Set(local.map((held) => held.claim.workspace));
  const seen = sessions === "local" || !sessions.ok ? undefined : sessions.value.map(({ cwd, status, updatedAt }) => ({ cwd, busy: status === "busy", at: updatedAt.getTime() }));
  const folders = await foldersOf(start.value, forceLive, seen, asyncRunner);
  if (!folders.ok) return folders;
  const project = await projectInputs(start.value, folders.value);
  return { ok: true, value: {
    ...project,
    sessions,
    ...(shared && { knownClaims: known }), claims: [...knownElsewhere(known), ...local],
    ...(request.ownSessionId ? { ownSessionId: request.ownSessionId } : {}),
  } };
}

function foldersOf({ git, now, scanNames, mainline: { base, plans, states }, shared, started, trees }: BoardBase, forceLive: ReadonlySet<string>, sessions: readonly SeenSession[] | undefined, asyncRunner: AsyncRunner): Promise<Result<FolderLook>> {
  return lookAtFolders({ git, asyncRunner, names: scanNames, now, trees, forceLive, sessions, baseSha: base.sha, thisHost: hostname(),
    docs: recentSessionDocs(plans, now), tips: shared?.tips ?? [], started,
    ...(started === "all" && { specRoots: [...states.values()].map(({ spec }) => dirname(spec.path)) }) });
}

async function projectInputs({ named, projectDir, git, mainline, shared, lists: asked, trees }: BoardBase, { scans, counts, sessionDocs, oldestCheck, incomplete }: FolderLook): Promise<ProjectInputs> {
  const { base, commonDir, nodes, states, stages, backlog, settings, duplicates, plans } = mainline;
  const ahead = !named && mainAhead(git, base);
  const workspaces = loadWorkspaceViews(scans, nodes, plans.isJoined);
  const lists = await asked;
  const prs = lists ? prRows(lists, checkRules(settings.checks)) : "local";
  const judgedBy = { isAncestor: gitAncestry(git), evidence: gitMergeEvidence(git, base.branch, true) };
  const { docs: prDocs, merged } = unrecordedPrs({ states, nodes, plans, rows: prs !== "local" && prs.ok ? prs.value : [], defaultBranch: base.branch }, () => judgedBy);
  const files = !named && settings.board.record && plans.record.kind === "none" ? loadBacklog(projectDir) : backlog;
  const evidence = !named && settings.board.record && plans.record.kind === "read" ? fileEvidence(git, plans.record.view, files, projectDir) : undefined;
  const behind = !named && mainBehind(git, shared?.mainFolder, trees, base.branch);
  return {
    repo: repoName(commonDir),
    currentPath: checkoutRoot(git, projectDir),
    base, nodes, states, stages, plans,
    joinedActivity: joinedActivity([...states.keys()].flatMap((name) => plans.joined(name) ?? []), trees, (spec) => plans.specPrs(spec, prDocs.get(spec)), base.branch),
    workspaces, incomplete,
    worktreePaths: trees.map(tree => tree.path),
    counts: { ...counts, duplicates },
    backlogCount: backlog.length,
    cardFiles: { files, evidence, boardOn: settings.board.record, projectDir },
    prs, prDocs, owedMerges: prs === "local" ? [] : merged, ...(lists?.note !== undefined && { prsNote: lists.note }),
    prLinks: named ? new Map() : prLinks(states, workspaces, (spec) => (prDocs.get(spec) ?? plans.prs(spec))?.filter((doc) => !isArchivedPr(doc))),
    sessionDocs,
    thisHost: hostname(),
    ...(ahead ? { mainAhead: ahead } : {}), ...(behind && { mainBehind: behind }), ...(oldestCheck !== undefined && { oldestCheck }),
  };
}

// Documents from the record that wrote within the week; what each board section does with their age is its own.
function recentSessionDocs(plans: PlanSource, now: Date): SessionDoc[] {
  const view = recordViewOf(plans.record);
  return view ? readSessions(view).filter((doc) => now.getTime() - Date.parse(doc.lastWriteAt) < SESSION_KEPT_DAYS * 24 * 60 * 60_000) : [];
}

function prRows(lists: Result<PrLists>, rules: CheckRules): Result<PrRow[]> {
  return lists.ok ? { ok: true, value: toPrRows(lists.value.open, lists.value.recent, rules) } : lists;
}

// A branch's pr-opening.md often links its PR before the docs reach main; a spec on layout 2 links its PR documents.
function prLinks(states: ReadonlyMap<string, SpecState<AnySpec>>, workspaces: readonly WorkspaceView[], prs: (spec: string) => PrDoc[] | undefined): Map<string, number[]> {
  const links = new Map<string, number[]>();
  for (const views of [states, ...workspaces.map((workspace) => workspace.states)]) {
    for (const [spec, state] of views) {
      const numbers = linkedPrNumbers(docsOf(state.spec).read("pr-opening.md"), prs(spec));
      links.set(spec, [...new Set([...(links.get(spec) ?? []), ...numbers])]);
    }
  }
  return links;
}

// Resolved like worktree paths, so the board can match it against them.
function checkoutRoot(git: Git, projectDir: string): string {
  const root = git.out(["rev-parse", "--show-toplevel"]);
  return canonicalPath(root.ok ? root.value : projectDir);
}

export function repoName(commonDir: string): string {
  const folder = basename(commonDir);
  return folder === ".git" ? basename(dirname(commonDir)) : folder.replace(/\.git$/, "");
}
