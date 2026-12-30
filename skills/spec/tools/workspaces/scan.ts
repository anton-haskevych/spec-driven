import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { limited, type RunResult, ranOutOfTime, timedOutAfter, type AsyncRunner } from "../core/run";
import { specRoots } from "../core/spec-folders";
import { classifyWorkspace, type ClassifiedWorkspace, type MergeBase, type WorkspaceKind } from "./classify";
import { basesThatHold, committedPaths, committedSpecs, editedPaths, editedSpecs, mergeBaseOf, type FolderFacts } from "./folders";
import { loadWorkspaces, type Workspace } from "./list";

export interface WorkspaceScan {
  workspace: Workspace;
  specs: string[];
}

export interface IncompleteFolder {
  workspace: Workspace;
  kind: "timeout" | "unreadable" | "missing" | "unknown-base";
  reason: string;
  specs: readonly string[];
}

// Only these specs, but of every folder. What was remembered saves questions about commits, never about files.
interface Scope {
  names: readonly string[];
  known: ReadonlyMap<string, FolderFacts>;
  // Where main has specs. A folder that deleted such a place no longer shows it.
  roots?: readonly string[];
}

export interface WorkspaceScanResult {
  incomplete: IncompleteFolder[];
  scans: WorkspaceScan[];
  counts: { merged: number; unknownBase: number; unreadable: number };
}

export const SCAN_CONCURRENCY = 8;
const SCAN_TIMEOUT_MS = 15_000;
export const OUT_OF_TIME = "workspace scan timed out before all folders were checked";
export const NO_SHARED_HISTORY = "unknown merge base";

// Each live folder and the specs it changed.
export async function scanWorkspaces(git: Git, runner: AsyncRunner, baseSha: string, forceLive: ReadonlySet<string> | "all"): Promise<Result<WorkspaceScanResult>> {
  const workspaces = loadWorkspaces(git);
  if (!workspaces.ok) return workspaces;
  const live = forceLive === "all" ? new Set(workspaces.value.map(workspace => workspace.path)) : forceLive;
  return scanListedWorkspaces(runner, baseSha, live, workspaces.value);
}

// Reads every folder. A look that may use what is remembered is remembered-scan.ts.
export async function scanListedWorkspaces(runner: AsyncRunner, baseSha: string, forceLive: ReadonlySet<string>, workspaces: readonly Workspace[], scope?: Scope): Promise<Result<WorkspaceScanResult>> {
  const present = workspaces.filter(({ prunable }) => !prunable), known = scope?.known ?? new Map<string, FolderFacts>();
  const { bounded, timeouts } = scanRunner(runner, !!scope);
  const live = scope ? new Set(workspaces.map(({ path }) => path)) : forceLive;
  const paths = scope && { committed: committedPaths(scope.names), edited: editedPaths([...present.flatMap(({ path }) => specRoots(path)), ...scope.roots ?? []], scope.names) };
  const holding = await basesThatHold(bounded, present, baseSha, known);
  const read = await Promise.all(present.map(async (workspace): Promise<Read> => {
    const { path } = workspace, facts = holding.has(path) ? withSpecs(known.get(path), scope?.names) : undefined;
    const base: MergeBase = facts ? { commit: facts.mergeBase } : await mergeBaseOf(bounded, workspace, baseSha);
    const folder = classifyWorkspace(workspace, base, live);
    if (typeof base === "string") return { ...folder, specs: [], reason: base === "none" ? NO_SHARED_HISTORY : "cannot read workspace history" };
    if (folder.kind !== "live") return { ...folder, specs: [] };
    const [committed, edited] = await Promise.all([committedSpecs(bounded, workspace, base.commit, facts, paths?.committed), editedSpecs(bounded, path, paths?.edited)]);
    const reason = [committed, edited].find((each) => !each.ok);
    return { ...folder, specs: together(committed.ok ? committed.value : [], edited.ok ? edited.value : []), ...(reason && !reason.ok && { reason: reason.reason }) };
  }));
  // A folder that was not read in time would silently be missing from what is ready and what may start.
  const timeout = timeouts.values().next().value;
  if (timeout && !scope) return { ok: false, reason: timeout };
  const failed = read.flatMap(({ workspace, kind, reason, specs }): IncompleteFolder[] => reason === undefined ? [] : [incomplete(workspace, timeouts.get(workspace.path) ?? reason, together(specs, specsKnown(known.get(workspace.path))), timeouts.has(workspace.path) ? "timeout" : kind)]);
  return { ok: true, value: {
    scans: read.flatMap(({ workspace, kind, reason, specs }) => kind === "live" && reason === undefined ? [{ workspace, specs }] : []),
    counts: countsOf(read), incomplete: [...failed, ...missingFolders(workspaces, known)],
  } };
}

interface Read extends ClassifiedWorkspace {
  // Something about it couldn't be read.
  reason?: string;
  specs: string[];
}

export function countsOf(read: readonly { kind: WorkspaceKind; reason?: string }[]): WorkspaceScanResult["counts"] {
  const count = (kind: WorkspaceKind) => read.filter((folder) => folder.kind === kind).length;
  return { merged: count("merged"), unknownBase: count("unknown-base"), unreadable: count("unreadable") + read.filter(({ kind, reason }) => kind === "live" && reason !== undefined).length };
}

export const together = (...names: (readonly string[])[]) => [...new Set(names.flat())].sort();
export const specsKnown = (facts: FolderFacts | undefined) => together(facts?.committed ?? [], facts?.files?.specs ?? []);

const withSpecs = (facts: FolderFacts | undefined, names: readonly string[] = []): FolderFacts | undefined =>
  facts && names.length ? { ...facts, committed: facts.committed.filter((name) => names.includes(name)) } : facts;

export function incomplete(workspace: Workspace, reason: string, specs: readonly string[], kind: WorkspaceKind | "timeout"): IncompleteFolder {
  return { workspace, reason, specs, kind: kind === "timeout" || kind === "unknown-base" ? kind : "unreadable" };
}

export const missingFolders = (workspaces: readonly Workspace[], known: ReadonlyMap<string, FolderFacts>): IncompleteFolder[] =>
  workspaces.filter(({ prunable }) => prunable).map((workspace) => ({ workspace, kind: "missing", reason: "worktree is missing", specs: specsKnown(known.get(workspace.path)) }));

// `sharing`: the same question about commits is asked once in a clone. The files of each folder always get their own status.
export function scanRunner(runner: AsyncRunner, sharing: boolean) {
  const deadline = performance.now() + SCAN_TIMEOUT_MS;
  const timeouts = new Map<string, string>(), history = new Map<string, Promise<RunResult>>();
  const limitedGit = limited({ async run(argv, options) {
    const remaining = sharing ? 10_000 : Math.floor(deadline - performance.now());
    if (remaining <= 0) return { code: 124, stdout: "", stderr: timedOutAfter(SCAN_TIMEOUT_MS) };
    return runner.run(argv, { ...options, boundOutput: true, timeoutMs: Math.min(remaining, 10_000) });
  } }, SCAN_CONCURRENCY);
  const bounded: AsyncRunner = { async run(argv, options) {
    const key = sharing && !argv.includes("status") && JSON.stringify(argv);
    const prior = key && history.get(key);
    const pending = prior || limitedGit.run(argv, options);
    if (key) history.set(key, pending);
    let result = await pending;
    if (prior && result.code !== 0) result = await limitedGit.run(argv, options);
    if (ranOutOfTime(result)) {
      const path = options?.cwd ?? "";
      timeouts.set(path, !sharing && performance.now() >= deadline ? OUT_OF_TIME
        : `workspace scan timed out in ${path} (${argv.includes("status") ? "status" : "history"})`);
    }
    return result;
  } };
  return { bounded, timeouts };
}
