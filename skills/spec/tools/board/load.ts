import { localGitReaders } from "../core/local-git";
import { planProblem } from "../plan/progress";
import { basename, dirname, join } from "node:path";
import { readTextIfExists } from "../core/files";
import { gitAt, runnerName, type Git } from "../core/git";
import type { Result } from "../core/result";
import { defaultBranch, type AsyncRunner, type Runner } from "../core/run";
import type { SpecState } from "../core/spec-state";
import { loadMainline, type Mainline } from "../mainline/load";
import { fetchPrLists, type PrLists } from "../pr/gh-lists";
import type { PrDoc } from "../plan/docs/pr-doc";
import { linkedPrNumbers } from "../pr/resolve";
import { toPrRows, type PrRow } from "../pr/checks/rollup";
import { heldClaims, remoteHeldClaims, withoutTakenOver } from "../claims/held";
import type { StoredRuntimeClaimDeps } from "../claims/read-stored-runtime";
import { loadRuntimeBoardClaimInputs, type RuntimeBoardClaimInputs } from "./runtime-claim-inputs";
import { sameSource } from "../runtime/identity";
import { legacyEffect } from "../runtime/legacy-writer";
import { hostname } from "node:os";
import { withLocalWork } from "./local-work";
import { mainAhead } from "./main-ahead";
import { readSessions, registeredSources, SESSION_KEPT_DAYS } from "../sessions/list";
import type { SessionDoc } from "../sessions/session-doc";
import type { PlanSource } from "../plan/read-plans";
import { recordViewOf } from "../record/read";
import { loadLiveSessions, type LiveSession } from "../sessions/live";
import { psProcStarts } from "../sessions/proc-starts";
import { scanListedWorkspaces, type WorkspaceScanResult } from "../workspaces/scan";
import { canonicalPath, loadWorkspaces, type Workspace } from "../workspaces/list";
import { loadWorkspaceViews } from "../workspaces/views";
import type { BoardInputs, WorkspaceView } from "./inputs";
import { joinedActivity } from "./joined-activity";
import { boardPrDocs, type BoardPrDocs } from "./pr-sync";
import { validateRecordDoc } from "../plan/kinds";
import { prSyncPlan, staleForDoc, type IsAncestor, type PrObserved, type PrSighting } from "../plan/pr-sync";
import { gitAncestry } from "../plan/pr-sync-send";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { buildBoard } from "./lanes";
import type { Board } from "./model";

export const FETCH_TIMEOUT_MS = 10_000;

export interface BoardRequest { reviews?: boolean; local: boolean; ownSessionId?: string }

export interface BoardRunners { runner: Runner; asyncRunner: AsyncRunner; claudeHome: string }

type ProjectInputs = Omit<BoardInputs, "sessions" | "claims" | "ownSessionId">;
export interface RuntimeBoardInputs extends ProjectInputs, RuntimeBoardClaimInputs {}
export interface RuntimeBoardRunners extends Omit<StoredRuntimeClaimDeps, "readBaseStates" | "now"> {
  asyncRunner: AsyncRunner;
}

interface BoardBase {
  projectDir: string;
  git: Git;
  runner: Runner;
  now: Date;
  mainline: Mainline;
  prLists?: Promise<Result<PrLists>>;
}

const LOCAL_LIVENESS: Result<LiveSession[]> = { ok: false, reason: "--local skips sessions" };
const NO_SCAN: WorkspaceScanResult = { scans: [], counts: { merged: 0, unknownBase: 0, unreadable: 0 } };

export async function loadBoard(projectDir: string, request: BoardRequest, runners: BoardRunners, now: Date): Promise<Result<Board>> {
  const inputs = await loadBoardInputs(projectDir, request, runners, now);
  if (!inputs.ok) return inputs;
  return { ok: true, value: buildBoard(inputs.value, now, boardMe(projectDir, runners.runner)) };
}

// Board.me: the configured git name, absent when git has none.
export function boardMe(projectDir: string, runner: Runner): string | undefined {
  const me = runnerName(gitAt(projectDir, runner));
  return me.ok ? me.value : undefined;
}

export function loadBoardInputs(projectDir: string, request: BoardRequest, runners: BoardRunners, now: Date = new Date()): Promise<Result<BoardInputs>> {
  return readBoardInputs(projectDir, request, runners, now, syncPrDocs);
}

export function loadObservedBoardInputs(projectDir: string, request: BoardRequest, runners: BoardRunners, now: Date = new Date()): Promise<Result<BoardInputs>> {
  return readBoardInputs(projectDir, request, runners, now);
}

interface RuntimeBoardRequest { reviews?: boolean; local: boolean; purpose?: "published-status" }

export async function loadRuntimeBoardInputs(
  projectDir: string, request: RuntimeBoardRequest, runners: RuntimeBoardRunners, now: Date = new Date(),
): Promise<Result<RuntimeBoardInputs>> {
  if (request.local) runners = localGitReaders(runners);
  const start = await loadBoardBase(projectDir, request, runners, now);
  return start.ok ? runtimeInputs(start.value, request.local, runners) : start;
}

// Only the original single-host display may synchronize observed PR changes.
export async function loadClaudeDisplayInputs(
  projectDir: string, request: Pick<BoardRequest, "local">, runners: RuntimeBoardRunners, now: Date,
): Promise<Result<RuntimeBoardInputs>> {
  if (request.local) return loadRuntimeBoardInputs(projectDir, request, runners, now);
  const start = await loadBoardBase(projectDir, request, runners, now);
  if (!start.ok) return start;
  const { fetch } = start.value.mainline.base;
  const available = fetch !== "local" && fetch.ok;
  return runtimeInputs(start.value, request.local, available ? runners : { ...runners, remote: undefined }, syncPrDocs);
}

async function runtimeInputs(
  start: BoardBase, local: boolean, runners: RuntimeBoardRunners, sync?: typeof syncPrDocs,
): Promise<Result<RuntimeBoardInputs>> {
  const { git, mainline, projectDir, now } = start;
  const { record } = mainline.plans;
  if (record.kind === "newer") return { ok: false, reason: `unsupported board layout ${record.layout}` };
  if (record.kind === "none" && record.problem) return { ok: false, reason: record.problem };
  const sources = [...registeredSources(record, now), ...(runners.localSources ?? [])];
  const observed = await loadRuntimeBoardClaimInputs(projectDir, {
    runner: runners.runner,
    legacySource: runners.legacySource,
    localSources: local ? [] : sources,
    readers: local ? [] : runners.readers,
    remote: local ? undefined : runners.remote,
    readBaseStates: async () => ({ ok: true, value: mainline.states }),
    now: () => now.toISOString(),
  });
  if (!observed.ok) return observed;
  const { worktrees, claimedWorktreePaths } = observed.value;
  const scan = await scanListedWorkspaces(git, runners.asyncRunner, mainline.base.sha, claimedWorktreePaths, worktrees);
  if (!scan.ok) return scan;
  const { documents, remoteDocuments } = observed.value;
  const legacy = runners.legacySource;
  const compatible = legacy && sources.every((source) => sameSource(source, legacy))
    && documents.every(({ record }) => !Object.hasOwn(record, "schemaVersion"))
    && remoteDocuments?.every(({ document }) => !Object.hasOwn(document.record, "schemaVersion"));
  const project = await projectInputs(start, scan.value, worktrees, compatible ? sync : undefined);
  if (local) {
    const states = [project, ...project.workspaces].flatMap(view => [...view.states.values()]);
    const problem = planProblem(project.plans, states.map(state => state.spec));
    if (problem) return { ok: false, reason: problem };
  }
  return { ok: true, value: { ...project, ...observed.value } };
}

async function loadBoardBase(projectDir: string, { local, purpose, reviews }: RuntimeBoardRequest, runners: Pick<RuntimeBoardRunners, "runner" | "asyncRunner">, now: Date): Promise<Result<BoardBase>> {
  const branch = defaultBranch(projectDir, runners.runner);
  if (!branch) return { ok: false, reason: local ? "local board requires a cached origin/HEAD" : "no default branch (origin/HEAD is unset and gh did not answer)" };
  const prLists = local || purpose === "published-status" ? undefined : fetchPrLists(projectDir, runners.asyncRunner, undefined, reviews);
  const git = gitAt(projectDir, runners.runner);
  const mainline = await loadMainline(git, branch, { timeoutMs: FETCH_TIMEOUT_MS, local, now });
  return mainline.ok ? { ok: true, value: { projectDir, git, runner: runners.runner, now, mainline: mainline.value, prLists } } : mainline;
}

async function readBoardInputs(projectDir: string, request: BoardRequest, runners: BoardRunners, now: Date, sync?: typeof syncPrDocs): Promise<Result<BoardInputs>> {
  if (request.local) runners = localGitReaders(runners);
  const start = await loadBoardBase(projectDir, request, runners, now);
  if (!start.ok) return start;
  const { git, mainline: { base, states } } = start.value;
  const sessions = request.local ? "local" : loadLiveSessions(runners.claudeHome, psProcStarts(runners.runner));
  const trees = loadWorkspaces(git);
  const ownFiles = heldClaims(git, sessions === "local" ? LOCAL_LIVENESS : sessions, states, trees);
  const claimSample: import("./inputs").ClaimSample = { local: ownFiles.map(row => row.claim) };
  const remote = request.local ? { ok: true as const, value: [] } : remoteHeldClaims(git, ownFiles, rows => { claimSample.remote = rows; });
  if (!remote.ok) return remote;
  const local = withoutTakenOver(ownFiles, remote.value);
  const forceLive = new Set(local.map((held) => held.claim.workspace));
  const scanned = trees.ok ? await scanListedWorkspaces(git, runners.asyncRunner, base.sha, forceLive, trees.value) : trees;
  if (trees.ok && !scanned.ok) return scanned;
  const project = await projectInputs(start.value, scanned.ok ? scanned.value : NO_SCAN, trees.ok ? trees.value : undefined, sync);
  return { ok: true, value: {
    ...project,
    sessions,
    claimSample, claims: [...remote.value, ...local],
    ...(request.ownSessionId ? { ownSessionId: request.ownSessionId } : {}),
  } };
}

async function projectInputs(
  { projectDir, git, runner, mainline, prLists, now }: BoardBase,
  { scans, counts }: WorkspaceScanResult, trees?: readonly Workspace[], sync?: typeof syncPrDocs,
): Promise<ProjectInputs> {
  const { base, commonDir, nodes, states, stages, backlog, settings, duplicates, plans } = mainline;
  const ahead = mainAhead(git, base);
  const workspaces = loadWorkspaceViews(scans, nodes, plans.isJoined);
  const paths = trees?.map((tree) => tree.path);
  const prs = prLists ? prRows(await prLists, settings.checks.external) : "local";
  const isAncestor = gitAncestry(git);
  const { docs: prDocs, sightings } = observedPrDocs([...states.keys()], plans, prs, isAncestor);
  if (sync && sightings.length > 0) await legacyEffect(projectDir, runner, () => sync(git, sightings, isAncestor, plans));
  const thisHost = hostname();
  return {
    repo: repoName(commonDir),
    currentPath: checkoutRoot(git, projectDir),
    base, nodes, states, stages, plans,
    joinedActivity: joinedActivity([...states.keys()].flatMap((name) => plans.joined(name) ?? []), trees ?? [], (spec) => prDocs.get(spec), base.branch),
    workspaces,
    worktreePaths: paths ?? workspaces.map((workspace) => workspace.path),
    counts: { ...counts, duplicates },
    backlogCount: backlog.length,
    prs, prDocs,
    prLinks: prLinks(states, workspaces, (spec) => prDocs.get(spec) ?? plans.prs(spec)),
    sessionDocs: withLocalWork(recentSessionDocs(plans, now), thisHost, paths ?? [], runner),
    thisHost,
    ...(ahead ? { mainAhead: ahead } : {}),
  };
}

// Documents from the record that wrote within the week; what each board section does with their age is its own.
function recentSessionDocs(plans: PlanSource, now: Date): SessionDoc[] {
  const view = recordViewOf(plans.record);
  return view ? readSessions(view).filter((doc) => now.getTime() - Date.parse(doc.lastWriteAt) < SESSION_KEPT_DAYS * 24 * 60 * 60_000) : [];
}

function prRows(lists: Result<PrLists>, externalPatterns: readonly string[]): Result<PrRow[]> {
  return lists.ok ? { ok: true, value: toPrRows(lists.value.open, lists.value.recent, externalPatterns) } : lists;
}

// A branch's pr-opening.md often links its PR before the docs reach main; a spec on layout 2 links its PR documents.
function prLinks(states: ReadonlyMap<string, SpecState>, workspaces: readonly WorkspaceView[], prs: (spec: string) => PrDoc[] | undefined): Map<string, number[]> {
  const links = new Map<string, number[]>();
  for (const views of [states, ...workspaces.map((workspace) => workspace.states)]) {
    for (const [spec, state] of views) {
      const numbers = linkedPrNumbers(readTextIfExists(join(state.spec.dir, "pr-opening.md")), prs(spec));
      links.set(spec, [...new Set([...(links.get(spec) ?? []), ...numbers])]);
    }
  }
  return links;
}

function observedPrDocs(specs: readonly string[], plans: PlanSource, prs: BoardInputs["prs"], isAncestor: IsAncestor): BoardPrDocs {
  const stale = (spec: string, doc: PrDoc, seen: PrObserved) => {
    const joined = plans.joined(spec);
    return joined !== undefined && staleForDoc(joined.spec, doc, seen, isAncestor);
  };
  return boardPrDocs(specs, plans.prs, prs !== "local" && prs.ok ? prs.value : [], stale);
}

async function syncPrDocs(git: Git, sightings: readonly PrSighting[], isAncestor: IsAncestor, plans: ProjectInputs["plans"]): Promise<void> {
  const port = gitRecordPort(git);
  if (port) await writeRecord(port, prSyncPlan(sightings, isAncestor, recordViewOf(plans.record)), { validate: validateRecordDoc });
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
