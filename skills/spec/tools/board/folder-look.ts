import { basename } from "node:path";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import type { AsyncRunner } from "../core/run";
import { sameHost, type SessionDoc } from "../sessions/session-doc";
import { commitsNowhereElse, hasRemote } from "../workspaces/changes";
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
  // A session writes its document when it writes to the board. Of an app that can't be asked nothing else is known.
  const seen = sessions && [...sessions, ...reported.map(({ path, doc }) => ({ cwd: path, busy: false, at: Date.parse(doc.lastWriteAt) }))];
  const [scan, ahead] = await Promise.all([scanListedWorkspaces(asyncRunner, baseSha, forceLive, trees, {
    known: remembers ? knownFolders(git) : new Map(), now: now.getTime(), activity: seen && activityIn(seen, paths), own, evenWhenMerged: new Set(reported.map(({ path }) => path)),
    keep(folders) { if (remembers) rememberFolders(git, folders); },
  }), commitsAhead(git, asyncRunner, reported.map(({ path }) => path), tips)]);
  if (!scan.ok) return scan;
  const { scans, counts, folders } = scan.value;
  const checks = scans.flatMap(({ workspace }) => folders.get(workspace.path)?.files?.at ?? []);
  return { ok: true, value: {
    scans, counts, ...(checks.length && { oldestCheck: Math.min(...checks) }),
    sessionDocs: withLocalWork(docs, reported, folders, ahead),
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

interface Reported {
  path: string;
  doc: SessionDoc;
}

// The folders of this computer whose sessions said they hold work that no remote has.
function withReportedWork(docs: readonly SessionDoc[], thisHost: string, paths: readonly string[]): Reported[] {
  const pathOf = new Map(paths.map((path) => [basename(path), path]));
  return docs.flatMap((doc) => {
    const path = sameHost(doc.host, thisHost) && (doc.ahead ?? 0) + (doc.edited ?? 0) > 0 ? pathOf.get(doc.tree) : undefined;
    return path === undefined ? [] : [{ path, doc }];
  });
}

// A push leaves no trace in the folder, so this is counted each time.
async function commitsAhead(git: Git, runner: AsyncRunner, paths: readonly string[], tips: readonly string[]): Promise<Map<string, number>> {
  const remote = paths.length ? hasRemote(git) : undefined;
  if (!remote?.ok || !remote.value) return new Map();
  const counted = await Promise.all([...new Set(paths)].map(async (path) => [path, await commitsNowhereElse(runner, path, tips)] as const));
  return new Map(counted.flatMap(([path, ahead]) => (ahead === undefined ? [] : [[path, ahead]])));
}

// A document's counts are from its session's last write, a folder's edits from when it was last read. The later one counts.
// Another computer's document stays as it was written.
function withLocalWork(docs: readonly SessionDoc[], reported: readonly Reported[], folders: ReadonlyMap<string, FolderFacts>, commits: ReadonlyMap<string, number>): SessionDoc[] {
  const pathOf = new Map(reported.map(({ doc, path }) => [doc, path]));
  return docs.map((doc) => {
    const path = pathOf.get(doc), files = path === undefined ? undefined : folders.get(path)?.files;
    if (path === undefined || !files) return doc;
    const { ahead: _then, edited, ...rest } = doc;
    const ahead = commits.get(path);
    return { ...rest, edited: files.at >= Date.parse(doc.lastWriteAt) ? files.edited.length : edited ?? 0, ...(ahead !== undefined && { ahead }) };
  });
}
