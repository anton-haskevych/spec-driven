import { basename } from "node:path";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import type { AsyncRunner } from "../core/run";
import { sameHost, type SessionDoc } from "../sessions/session-doc";
import { commitsNowhereElse, hasRemote, type TreeWork } from "../workspaces/changes";
import type { Activity } from "../workspaces/folder-rules";
import { knownFolders, rememberFolders } from "../workspaces/folder-store";
import type { FolderFacts } from "../workspaces/folders";
import type { Workspace } from "../workspaces/list";
import { ownerOf } from "../workspaces/owner";
import { scanListedWorkspaces, type WorkspaceScanResult } from "../workspaces/scan";

export interface SeenSession {
  cwd: string;
  busy: boolean;
  // When its status last changed.
  at: number;
}

interface LookRequest {
  git: Git;
  asyncRunner: AsyncRunner;
  baseSha: string;
  now: Date;
  trees: readonly Workspace[];
  forceLive: ReadonlySet<string>;
  // The folder the command runs in.
  own: string;
  thisHost: string;
  // Undefined: nobody could tell who is at work.
  sessions: readonly SeenSession[] | undefined;
  docs: readonly SessionDoc[];
  // Commits a round saw on the remote, whichever clone pushed them.
  tips: readonly string[];
  // Start from what earlier looks found, and keep what this one finds.
  remembers: boolean;
}

export interface FolderLook extends Pick<WorkspaceScanResult, "scans" | "counts"> {
  sessionDocs: SessionDoc[];
  // When the files of the folder that waits longest were read.
  oldestCheck?: number;
}

// The folders of this clone as they are now. Only those where something can have changed are read again.
export async function lookAtFolders({ git, asyncRunner, baseSha, now, trees, forceLive, own, thisHost, sessions, docs, tips, remembers }: LookRequest): Promise<Result<FolderLook>> {
  const paths = trees.map(({ path }) => path);
  const reported = withReportedWork(docs, thisHost, paths);
  const scan = await scanListedWorkspaces(asyncRunner, baseSha, forceLive, trees, {
    known: remembers ? knownFolders(git) : new Map(), now: now.getTime(), activity: sessions && activityIn(sessions, paths), always: new Set([own, ...reported]),
    keep(folders) { if (remembers) rememberFolders(git, folders); },
  });
  if (!scan.ok) return scan;
  const { scans, counts, folders } = scan.value;
  const checks = scans.flatMap(({ workspace }) => folders.get(workspace.path)?.files?.at ?? []);
  return { ok: true, value: {
    scans, counts, ...(checks.length && { oldestCheck: Math.min(...checks) }),
    sessionDocs: withLocalWork(docs, thisHost, await workIn(git, asyncRunner, reported, folders, tips)),
  } };
}

function activityIn(sessions: readonly SeenSession[], paths: readonly string[]): Map<string, Activity> {
  const activity = new Map<string, Activity>();
  for (const { cwd, busy, at } of sessions) {
    const path = ownerOf(cwd, paths);
    if (path === undefined) continue;
    const seen = activity.get(path);
    activity.set(path, { busy: busy || !!seen?.busy, at: Math.max(at, seen?.at ?? 0) });
  }
  return activity;
}

const leftWork = (doc: SessionDoc, thisHost: string) => sameHost(doc.host, thisHost) && (doc.ahead ?? 0) + (doc.edited ?? 0) > 0;

function withReportedWork(docs: readonly SessionDoc[], thisHost: string, paths: readonly string[]): string[] {
  const trees = new Set(docs.filter((doc) => leftWork(doc, thisHost)).map(({ tree }) => tree));
  return paths.filter((path) => trees.has(basename(path)));
}

async function workIn(git: Git, runner: AsyncRunner, paths: readonly string[], folders: ReadonlyMap<string, FolderFacts>, tips: readonly string[]): Promise<Map<string, TreeWork>> {
  const remote = paths.length ? hasRemote(git) : undefined;
  const work = await Promise.all(paths.map(async (path): Promise<[string, TreeWork][]> => {
    const files = folders.get(path)?.files;
    if (!files) return [];
    const ahead = remote?.ok && remote.value ? await commitsNowhereElse(runner, path, tips) : undefined;
    return [[basename(path), { edited: files.edited.length, ...(ahead !== undefined && { ahead }) }]];
  }));
  return new Map(work.flat());
}

// A document's counts are from its session's last write. A folder on this computer can be looked at, another computer's
// document stays as it was written.
function withLocalWork(docs: readonly SessionDoc[], thisHost: string, work: ReadonlyMap<string, TreeWork>): SessionDoc[] {
  return docs.map((doc) => {
    const found = leftWork(doc, thisHost) && work.get(doc.tree);
    if (!found) return doc;
    const { ahead: _then, edited: _edited, ...rest } = doc;
    return { ...rest, ...found };
  });
}
