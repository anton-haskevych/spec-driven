import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { limited, ranOutOfTime, timedOutAfter, type AsyncRunner } from "../core/run";
import { classifyWorkspace, type ClassifiedWorkspace, type WorkspaceKind } from "./classify";
import { committedSpecs, editedFiles, editedSpecs, mergeBaseOf, type FolderFacts, type FolderFiles } from "./folders";
import { changedSince, maybeAtWork, type Activities, type FolderToCheck } from "./folder-rules";
import { loadWorkspaces, type Workspace } from "./list";

export interface WorkspaceScan {
  workspace: Workspace;
  specs: string[];
}

export interface WorkspaceScanResult {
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

export async function scanListedWorkspaces(runner: AsyncRunner, baseSha: string, forceLive: ReadonlySet<string>, workspaces: readonly Workspace[], memory?: ScanMemory): Promise<Result<WorkspaceScanResult>> {
  const bounded = withDeadline(runner);
  const listed = await Promise.all(workspaces.filter(({ prunable }) => !prunable).map(async (workspace) => {
    const known = memory?.known.get(workspace.path);
    const base = await mergeBaseOf(bounded, workspace, baseSha, known);
    const files = known?.head === workspace.head ? known.files : undefined;
    return { ...classifyWorkspace(workspace, base, forceLive), path: workspace.path, mergeBase: typeof base === "string" ? undefined : base.commit, known, ...(files && { files }) };
  }));
  const check = memory && changedSince(listed.filter(({ kind, path }) => kind === "live" || memory.evenWhenMerged.has(path)), memory.now, memory.activity);
  const read = await Promise.all(listed.map((folder) => readFolder(bounded, folder, baseSha, memory, check)));
  const folders = new Map(read.flatMap(({ workspace: { path }, facts }) => (facts ? [[path, facts] as const] : [])));
  memory?.keep(folders);
  // A folder that was not read in time would silently be missing from what is ready and what may start.
  if (bounded.timeout) return { ok: false, reason: bounded.timeout };
  const live = read.filter(({ kind }) => kind === "live");
  const count = (kind: WorkspaceKind) => read.filter((folder) => folder.kind === kind).length;
  return {
    ok: true,
    value: {
      scans: live.flatMap(({ workspace, facts, specs }) => (facts ? [{ workspace, specs }] : [])),
      counts: { merged: count("merged"), unknownBase: count("unknown-base"), unreadable: count("unreadable") + live.filter(({ facts }) => !facts).length },
      folders,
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
  specs: string[];
}

async function readFolder(runner: AsyncRunner, { workspace, kind, mergeBase, known, files }: Listed, main: string, memory: ScanMemory | undefined, check: ReadonlySet<string> | undefined): Promise<Read> {
  const { path, head } = workspace;
  const unread = { workspace, kind, specs: [] };
  if (mergeBase === undefined) return unread;
  const facts: FolderFacts = { head, main, mergeBase, committed: [] };
  if (kind !== "live" && !memory?.evenWhenMerged.has(path)) return { ...unread, facts };
  if (!memory) {
    const [committed, edited] = await Promise.all([committedSpecs(runner, workspace, mergeBase, known), editedSpecs(runner, path)]);
    return committed.ok && edited.ok ? { workspace, kind, facts, specs: together(committed.value, edited.value) } : unread;
  }
  const [committed, read] = await Promise.all([committedSpecs(runner, workspace, mergeBase, known), check?.has(path) ? editedFiles(runner, workspace) : undefined]);
  if (!committed.ok || read?.ok === false) return unread;
  const now = read ? { ...read.value, at: memory.now, busy: maybeAtWork(memory.activity, path) } : files;
  return { workspace, kind, facts: { ...facts, committed: committed.value, ...(now && { files: now }) }, specs: together(committed.value, now?.specs ?? []) };
}

const together = (...names: (readonly string[])[]) => [...new Set(names.flat())].sort();

// One limit for all folders together, and the first command that ran out of it.
function withDeadline(runner: AsyncRunner): AsyncRunner & { timeout?: string } {
  const deadline = performance.now() + SCAN_TIMEOUT_MS;
  const bounded: AsyncRunner & { timeout?: string } = limited({ async run(argv, options) {
    const remaining = Math.floor(deadline - performance.now());
    const result = remaining > 0
      ? await runner.run(argv, { ...options, boundOutput: true, timeoutMs: Math.min(remaining, 10_000) })
      : { code: 124, stdout: "", stderr: timedOutAfter(SCAN_TIMEOUT_MS) };
    if (ranOutOfTime(result)) bounded.timeout ??= `workspace scan timed out in ${options?.cwd} (${argv.includes("status") ? "status" : "history"})`;
    return result;
  } }, SCAN_CONCURRENCY);
  return bounded;
}
