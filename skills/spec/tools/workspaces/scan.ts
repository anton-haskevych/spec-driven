import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { limited, type RunResult, ranOutOfTime, timedOutAfter, type AsyncRunner } from "../core/run";
import { classifyWorkspace, type ClassifiedWorkspace, type WorkspaceKind } from "./classify";
import { specPaths, committedSpecs, editedFiles, editedSpecs, mergeBaseOf, type FolderFacts, type FolderFiles } from "./folders";
import { changedSince, maybeAtWork, type Activities, type FolderToCheck } from "./folder-rules";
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

interface Scope {
  names: readonly string[];
  known: ReadonlyMap<string, FolderFacts>;
}

export interface WorkspaceScanResult {
  incomplete: IncompleteFolder[];
  scans: WorkspaceScan[];
  counts: { merged: number; unknownBase: number; unreadable: number };
  // By path: what is known of each folder now.
  folders: ReadonlyMap<string, FolderFacts>;
}

// What is known already. Only what changed since is read again.
export interface ScanMemory {
  known: ReadonlyMap<string, FolderFacts>;
  now: number;
  activity: Activities;
  // Folders to keep an eye on although all their commits are on main.
  evenWhenMerged: ReadonlySet<string>;
  // Also called when time ran out, so the next scan carries on from there.
  keep(folders: ReadonlyMap<string, FolderFacts>): void;
}

export const SCAN_CONCURRENCY = 8;
const SCAN_TIMEOUT_MS = 15_000;

// Each live folder and the specs it changed. Without a memory every folder is read, but only its spec documents.
export async function scanWorkspaces(git: Git, runner: AsyncRunner, baseSha: string, forceLive: ReadonlySet<string> | "all"): Promise<Result<WorkspaceScanResult>> {
  const workspaces = loadWorkspaces(git);
  if (!workspaces.ok) return workspaces;
  const live = forceLive === "all" ? new Set(workspaces.value.map(workspace => workspace.path)) : forceLive;
  return scanListedWorkspaces(runner, baseSha, live, workspaces.value);
}

export async function scanListedWorkspaces(runner: AsyncRunner, baseSha: string, forceLive: ReadonlySet<string>, workspaces: readonly Workspace[], options?: ScanMemory | Scope): Promise<Result<WorkspaceScanResult>> {
  const scope = options && "names" in options ? options : undefined;
  const memory = options && "keep" in options ? options : undefined;
  const paths = scope?.names.length ? specPaths(scope.names) : undefined;
  const { bounded, timeouts } = scanRunner(runner, !!scope);
  const livePaths = scope ? new Set(workspaces.map(w => w.path)) : forceLive;
  const listed = await Promise.all(workspaces.filter(({ prunable }) => !prunable).map(async (workspace) => {
    const cached = options?.known.get(workspace.path);
    const known = cached && scope?.names.length ? { ...cached, committed: cached.committed.filter(name => scope.names.includes(name)) } : cached;
    const base = await mergeBaseOf(bounded, workspace, baseSha, known);
    const files = known?.head === workspace.head ? known.files : undefined;
    return { ...classifyWorkspace(workspace, base, livePaths), path: workspace.path, mergeBase: typeof base === "string" ? undefined : base.commit, known, ...(files && { files }) };
  }));
  const check = memory && changedSince(listed.filter(({ kind, path }) => kind === "live" || memory.evenWhenMerged.has(path)), memory.now, memory.activity);
  const read = await Promise.all(listed.map((folder) => readFolder(bounded, folder, baseSha, memory, check, paths)));
  const folders = new Map(read.flatMap(({ workspace: { path }, facts }) => (facts ? [[path, facts] as const] : [])));
  memory?.keep(folders);
  // A folder that was not read in time would silently be missing from what is ready and what may start.
  const timeout = timeouts.values().next().value;
  if (timeout && !scope) return { ok: false, reason: timeout };
  const incomplete = incompleteFolders(read, workspaces, timeouts, options?.known);
  const live = read.filter(({ kind }) => kind === "live");
  const count = (kind: WorkspaceKind) => read.filter((folder) => folder.kind === kind).length;
  return {
    ok: true,
    value: {
      scans: live.flatMap(({ workspace, facts, specs }) => (facts ? [{ workspace, specs }] : [])),
      counts: { merged: count("merged"), unknownBase: count("unknown-base"), unreadable: count("unreadable") + live.filter(({ facts }) => !facts).length },
      folders, incomplete,
    },
  };
}

interface Listed extends ClassifiedWorkspace, FolderToCheck {
  mergeBase: string | undefined;
  known: FolderFacts | undefined;
  files?: FolderFiles;
}

interface Read extends ClassifiedWorkspace {
  // Undefined: something about it couldn't be read.
  facts?: FolderFacts;
  reason?: string;
  specs: string[];
}

async function readFolder(runner: AsyncRunner, { workspace, kind, mergeBase, known, files }: Listed, main: string, memory: ScanMemory | undefined, check: ReadonlySet<string> | undefined, paths?: string[]): Promise<Read> {
  const { path, head } = workspace;
  const unread = { workspace, kind, specs: [] };
  if (mergeBase === undefined) return unread;
  const facts: FolderFacts = { head, main, mergeBase, committed: [] };
  if (kind !== "live" && !memory?.evenWhenMerged.has(path)) return { ...unread, facts };
  if (!memory) {
    const [committed, edited] = await Promise.all([committedSpecs(runner, workspace, mergeBase, known, paths), editedSpecs(runner, path, paths)]);
    if (!committed.ok) return { ...unread, reason: committed.reason, specs: edited.ok ? edited.value : [] };
    if (!edited.ok) return { ...unread, reason: edited.reason, specs: [...committed.value] };
    return { workspace, kind, facts, specs: together(committed.value, edited.value) };
  }
  const [committed, read] = await Promise.all([committedSpecs(runner, workspace, mergeBase, known), check?.has(path) ? editedFiles(runner, workspace) : undefined]);
  if (!committed.ok || read?.ok === false) return unread;
  const now = read ? { ...read.value, at: memory.now, busy: maybeAtWork(memory.activity, path) } : files;
  return { workspace, kind, facts: { ...facts, committed: committed.value, ...(now && { files: now }) }, specs: together(committed.value, now?.specs ?? []) };
}

const together = (...names: (readonly string[])[]) => [...new Set(names.flat())].sort();

function incompleteFolders(read: Read[], trees: readonly Workspace[], timeouts: Map<string, string>, known?: ReadonlyMap<string, FolderFacts>): IncompleteFolder[] {
  const missing = trees.filter(w => w.prunable).map(workspace => {
    const prior = known?.get(workspace.path);
    return { workspace, kind: "missing" as const, reason: "worktree is missing", specs: together(prior?.committed ?? [], prior?.files?.specs ?? []) };
  });
  const failed = read.flatMap(({ workspace, kind, facts, reason, specs }): IncompleteFolder[] => {
    if (facts) return [];
    const timeout = timeouts.get(workspace.path), prior = known?.get(workspace.path);
    const cause = kind === "unknown-base" ? "unknown-base" : "unreadable";
    return [{ workspace, kind: timeout ? "timeout" : cause, reason: timeout ?? reason ?? (cause === "unknown-base" ? "unknown merge base" : "cannot read workspace history"),
      specs: together(specs, prior?.committed ?? [], prior?.files?.specs ?? []) }];
  });
  return [...failed, ...missing];
}

// A scoped look shares immutable comparisons within this clone. Working copies always get their own status.
function scanRunner(runner: AsyncRunner, scoped: boolean) {
  const deadline = performance.now() + SCAN_TIMEOUT_MS;
  const timeouts = new Map<string, string>(), history = new Map<string, Promise<RunResult>>();
  const limitedGit = limited({ async run(argv, options) {
    const remaining = scoped ? 10_000 : Math.floor(deadline - performance.now());
    if (remaining <= 0) return { code: 124, stdout: "", stderr: timedOutAfter(SCAN_TIMEOUT_MS) };
    return runner.run(argv, { ...options, boundOutput: true, timeoutMs: Math.min(remaining, 10_000) });
  } }, SCAN_CONCURRENCY);
  const bounded: AsyncRunner = { async run(argv, options) {
    const key = scoped && !argv.includes("status") && JSON.stringify(argv);
    const prior = key && history.get(key);
    const pending = prior || limitedGit.run(argv, options);
    if (key) history.set(key, pending);
    let result = await pending;
    if (prior && result.code !== 0) result = await limitedGit.run(argv, options);
    if (ranOutOfTime(result)) {
      const path = options?.cwd ?? "";
      timeouts.set(path, !scoped && performance.now() >= deadline ? "workspace scan timed out before all folders were checked"
        : `workspace scan timed out in ${path} (${argv.includes("status") ? "status" : "history"})`);
    }
    return result;
  } };
  return { bounded, timeouts };
}
