import { basename } from "node:path";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import type { AsyncRunner } from "../core/run";
import { sameHost, type SessionDoc } from "../sessions/session-doc";
import { hasRemote } from "../workspaces/changes";
import type { Activity } from "../workspaces/folder-rules";
import { knownFolders, rememberFolders } from "../workspaces/folder-store";
import { NOTHING_KNOWN, type FolderFacts } from "../workspaces/folders";
import { commitsNowhereElse } from "../workspaces/history";
import type { Workspace } from "../workspaces/list";
import { ownerOf } from "../workspaces/owner";
import { scanListedWorkspaces, type WorkspaceScanResult } from "../workspaces/scan";
import { lookTogether, type StartedReads } from "../workspaces/shared-look";

export interface SeenSession {
  cwd: string;
  busy: boolean;
  // When its status last changed.
  at: number;
}

// `nothing`: a look that others take as often as they like. `own`: the folder the command runs in as it is
// now, because whoever just edited something there wants to see it. What changed elsewhere shows once the process behind the
// command read it (catch-up.ts). `all`: the check before work starts. What was remembered could hide a finished task
// or somebody at work.
export type ReadNow = "nothing" | "own" | "all";

interface LookRequest {
  git: Git;
  asyncRunner: AsyncRunner;
  baseSha: string;
  now: Date;
  trees: readonly Workspace[];
  // Only these specs. None: a crew of the whole board, which needs no more than they do.
  names?: readonly string[];
  forceLive: ReadonlySet<string>;
  thisHost: string;
  // Undefined: nobody could tell who is at work.
  sessions: readonly SeenSession[] | undefined;
  docs: readonly SessionDoc[];
  // Commits a round saw on the remote, whichever clone pushed them.
  tips: readonly string[];
  // Where main has specs.
  specRoots?: readonly string[];
  // "all": every folder is read, whatever is remembered.
  started: StartedReads | "all";
}

export interface FolderLook extends Pick<WorkspaceScanResult, "scans" | "counts" | "incomplete"> {
  sessionDocs: SessionDoc[];
  // When the files of the folder that waits longest were read.
  oldestCheck?: number;
}

// The folders of this clone, as far as this look has to know them.
export async function lookAtFolders(request: LookRequest): Promise<Result<FolderLook>> {
  const { git, asyncRunner, baseSha, now, trees, forceLive, thisHost, sessions, docs, tips, started, names } = request;
  if (started === "all") return readAll(request);
  const paths = trees.map(({ path }) => path);
  const reported = withReportedWork(docs, thisHost, paths);
  // A session writes its document when it writes to the board. Of an app that can't be asked nothing else is known.
  const seen = sessions && [...sessions, ...reported.map(({ path, doc }) => ({ cwd: path, busy: false, at: Date.parse(doc.lastWriteAt) }))];
  const activity = seen && activityIn(seen, paths);
  // With `names` every folder counts, also one without a commit of its own.
  const live = names ? new Set(paths) : forceLive;
  const [scan, ahead] = await Promise.all([
    lookTogether({ git, asyncRunner, main: baseSha, trees, now: now.getTime(), activity, live, started }),
    names ? new Map<string, number>() : commitsAhead(git, asyncRunner, trees.filter(({ path }) => reported.some((each) => each.path === path)), tips),
  ]);
  const { counts, folders } = scan, only = <T extends { specs: readonly string[] }>(each: T) => names?.length ? { ...each, specs: each.specs.filter((spec) => names.includes(spec)) } : each;
  const checks = scan.scans.flatMap(({ workspace }) => folders.get(workspace.path)?.files?.at ?? []);
  return { ok: true, value: {
    scans: scan.scans.map(only), incomplete: scan.incomplete.map(only), counts, ...(checks.length && { oldestCheck: Math.min(...checks) }),
    sessionDocs: names ? [...docs] : withLocalWork(docs, reported, folders, ahead),
  } };
}

async function readAll({ git, asyncRunner, baseSha, now, trees, forceLive, docs, names = [], specRoots: roots }: LookRequest): Promise<Result<FolderLook>> {
  const known = knownFolders(git), read = await scanListedWorkspaces(asyncRunner, baseSha, forceLive, trees, { names, known, ...(roots && { roots }) });
  if (!read.ok) return read;
  // The next look knows it from the start, and doesn't choose work that this check refuses again.
  const at = now.getTime(), unread = read.value.incomplete.filter(({ kind }) => kind !== "missing");
  rememberFolders(git, at, new Map(unread.map(({ workspace: { path }, reason }) => [path, { ...(known.get(path) ?? NOTHING_KNOWN), unread: { at, why: reason } }])));
  return { ok: true, value: { ...read.value, sessionDocs: [...docs] } };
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
async function commitsAhead(git: Git, runner: AsyncRunner, trees: readonly Workspace[], tips: readonly string[]): Promise<Map<string, number>> {
  const present = trees.filter(({ head, prunable }) => head && !prunable), remote = present.length ? hasRemote(git) : undefined;
  if (!remote?.ok || !remote.value) return new Map();
  const counted = await commitsNowhereElse(runner, present[0]!.path, present.map(({ head }) => head), tips);
  return new Map(present.flatMap(({ path, head }) => { const ahead = counted?.get(head); return ahead === undefined ? [] : [[path, ahead]]; }));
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
