import type { AsyncRunner } from "../core/run";
import { classifyWorkspace, type MergeBase, type WorkspaceKind } from "./classify";
import { basesThatHold, committedSpecs, editedFiles, mergeBaseOf, NOTHING_KNOWN, type FolderFacts } from "./folders";
import { maybeAtWork, type Activities } from "./folder-rules";
import { countsOf, incomplete, missingFolders, NO_SHARED_HISTORY, OUT_OF_TIME, scanRunner, specsKnown, type WorkspaceScanResult } from "./scan";
import type { Workspace } from "./list";

// A look at the folders from what earlier looks found. It reads only what this look has the turn for.

export interface Memory {
  known: ReadonlyMap<string, FolderFacts>;
  now: number;
  activity: Activities;
  // The folders this look reads.
  read: ReadonlySet<string>;
  // Whether it finds out what a new commit on main changed. Until somebody did, the merge bases of the main before are good.
  followsMain: boolean;
}

export interface RememberedScan extends WorkspaceScanResult {
  // What is known of each folder now. One that nothing changed of is the same object as before.
  folders: ReadonlyMap<string, FolderFacts>;
}

interface Seen {
  workspace: Workspace;
  kind: WorkspaceKind;
  facts?: FolderFacts;
  // Why it is unknown.
  reason?: string;
}

const FIRST_READ = "another session is reading it for the first time";

export async function scanRemembered(runner: AsyncRunner, main: string, live: ReadonlySet<string>, workspaces: readonly Workspace[], memory: Memory): Promise<RememberedScan> {
  const { bounded, timeouts } = scanRunner(runner, false);
  const present = workspaces.filter(({ prunable }) => !prunable);
  const holding = memory.followsMain ? await basesThatHold(bounded, present, main, memory.known) : undefined;
  const seen = await Promise.all(present.map(async (workspace): Promise<Seen> => {
    const prior = memory.known.get(workspace.path);
    const found = await lookedAt(bounded, workspace, main, prior, { ...memory, holds: !holding || holding.has(workspace.path) });
    if ("mergeBase" in found) return judged(workspace, found, live);
    const why = timeouts.get(workspace.path) ?? found.why, kind = why === NO_SHARED_HISTORY ? "unknown-base" : "unreadable";
    // Nobody tried this one, so the next look does.
    if (why === OUT_OF_TIME) return { ...(prior ? judged(workspace, prior, live) : { workspace, kind }), reason: why };
    return judged(workspace, { ...(prior ?? NOTHING_KNOWN), unread: { at: memory.now, why } }, live);
  }));
  return {
    scans: seen.flatMap(({ workspace, kind, facts }) => kind === "live" && facts ? [{ workspace, specs: specsKnown(facts) }] : []),
    counts: countsOf(seen),
    incomplete: [...seen.flatMap(({ workspace, kind, facts, reason }) => reason === undefined ? [] : [incomplete(workspace, reason, specsKnown(facts), /timed out/.test(reason) ? "timeout" : kind)]), ...missingFolders(workspaces, memory.known)],
    folders: new Map(seen.flatMap(({ workspace: { path }, facts }) => facts ? [[path, facts]] : [])),
  };
}

type Found = FolderFacts | { why: string };

async function lookedAt(runner: AsyncRunner, workspace: Workspace, main: string, prior: FolderFacts | undefined, { read, holds, now, activity, followsMain }: Memory & { holds: boolean }): Promise<Found> {
  const { path, head } = workspace, isRead = read.has(path), isSame = head !== "" && prior?.head === head;
  // Somebody else reads it now. What was known of the commit before is good enough for a look.
  if (!isSame && !isRead) return prior ?? NOTHING_KNOWN;
  if (isSame && holds && !isRead) return followsMain && prior.main !== main ? { ...prior, main } : prior;
  const base: MergeBase = isSame && holds ? { commit: prior.mergeBase } : await mergeBaseOf(runner, workspace, main);
  if (typeof base === "string") return { why: base === "none" ? NO_SHARED_HISTORY : "cannot read workspace history" };
  const [committed, files] = await Promise.all([committedSpecs(runner, workspace, base.commit, prior), isRead ? editedFiles(runner, workspace) : undefined]);
  if (!committed.ok) return { why: committed.reason };
  if (files && !files.ok) return { why: files.reason };
  const { files: before, unread } = isSame ? prior : {};
  return { head, main: isSame && holds && !followsMain ? prior.main : main, mergeBase: base.commit, committed: committed.value,
    ...(files ? { files: { ...files.value, at: now, busy: maybeAtWork(activity, path) } } : { ...(before && { files: before }), ...(unread && { unread }) }) };
}

function judged(workspace: Workspace, facts: FolderFacts, live: ReadonlySet<string>): Seen {
  const { files, unread } = facts;
  const why = unread && unread.at > (files?.at ?? 0) ? unread.why : files ? undefined : FIRST_READ;
  const isKnown = facts.head !== "";
  const kind = why === NO_SHARED_HISTORY ? "unknown-base" : isKnown ? classifyWorkspace(workspace, { commit: facts.mergeBase }, live).kind : "unreadable";
  return { workspace, kind, facts, ...(why !== undefined && { reason: why }) };
}
