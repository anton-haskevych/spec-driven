import type { Git } from "../core/git";
import type { Result } from "../core/result";
import { withGitSetting } from "../core/git-process";
import type { AsyncRunner } from "../core/run";
import { changedSince, maybeAtWork, waitingLongest, type Activities, type FolderToCheck } from "./folder-rules";
import { folderTurns, knownFolders, rememberFolders, type FolderTurns } from "./folder-store";
import { editedFiles, NOTHING_KNOWN, type FilesRead, type FolderFacts } from "./folders";
import { loadWorkspaces, type Workspace } from "./list";
import { scanRemembered, type RememberedScan } from "./remembered-scan";

// Many sessions look at the same folders. They share what each found, and no two read the same folder at once.

type Known = ReadonlyMap<string, FolderFacts>;

// What earlier looks found, and the folders this one reads already.
export interface StartedReads {
  known: Known;
  // Absent: it saves nothing, so it takes nobody's turn.
  turns?: FolderTurns;
  finished: Promise<ReadonlyMap<string, Result<FilesRead>>>;
}

interface Clone {
  git: Git;
  asyncRunner: AsyncRunner;
  trees: readonly Workspace[];
}

interface ReadsRequest extends Clone {
  now: number;
  // The folder that is read whatever is remembered of it.
  own?: string;
  saves: boolean;
  // Somebody waits for this look, so the folders whose turn has come are left to the look behind it (readWaitingFolders).
  turnsLater?: boolean;
}

// Whose turn it is depends on nothing else a board needs, so Git can read those folders while the board is put together.
// A board that can't be put together keeps its turns until they end by themselves.
export function startReads({ git, asyncRunner, trees, own, now, saves, turnsLater }: ReadsRequest): StartedReads {
  const known = knownFolders(git), turns = saves ? folderTurns(git, now) : undefined;
  const folders = toCheck(trees, known).filter(({ files }) => files);
  const waiting = turns && !turnsLater ? waitingLongest(folders.filter(({ path }) => path !== own), now) : [];
  const mine = [...folders.flatMap(({ path }) => path === own ? [path] : []), ...waiting.length && turns?.takePeriod() ? turns.take(waiting) : []];
  const finished = Promise.all(mine.map(async (path) => [path, await editedFiles(asyncRunner, { path })] as const)).then((read) => new Map(read));
  // A board that can't be put together never asks for them.
  finished.catch(() => undefined);
  return { known, finished, ...(turns && { turns }) };
}

const READ_BEHIND = 8;

// For a process that nobody waits for. A folder that waited long is not in memory any more, so its read takes seconds. One
// thread leaves the cores to whoever is at work. Who works there isn't known here, so what was known of that stays.
export async function readWaitingFolders(git: Git, asyncRunner: AsyncRunner, now: () => number): Promise<void> {
  const trees = loadWorkspaces(git), known = knownFolders(git);
  if (!trees.ok || !folderTurns(git, now()).takePeriod()) return;
  const quiet: AsyncRunner = { run: (argv, options = {}) => asyncRunner.run(argv, withGitSetting(options, "core.preloadIndex", "false")) };
  for (const path of waitingLongest(toCheck(trees.value, known).filter(({ files }) => files), now(), READ_BEHIND)) {
    const at = now(), turns = folderTurns(git, at), facts = known.get(path)!;
    if (!turns.take([path]).size) continue;
    try {
      rememberFolders(git, at, new Map([[path, afterRead(facts, await editedFiles(quiet, { path }), at, !!facts.files?.busy)]]));
    } finally { turns.giveBack(); }
  }
}

interface Look extends Clone {
  main: string;
  now: number;
  activity: Activities;
  live: ReadonlySet<string>;
  started: StartedReads;
}

export async function lookTogether({ git, asyncRunner, trees, main, now, activity, live, started }: Look): Promise<RememberedScan> {
  const { turns } = started, finished = await started.finished;
  let known: Known = withReads(started.known, finished, now, activity);
  const due = changedSince(toCheck(trees, known).filter(({ path }) => !finished.has(path)), now, activity);
  let read: ReadonlySet<string> = new Set(due);
  let followsMain = trees.some(({ path, head }) => known.get(path)?.head === head && known.get(path)?.main !== main);
  try {
    if (turns && (due.length || followsMain)) {
      const mine = turns.take(due);
      followsMain &&= turns.takeMain();
      // Somebody can have finished one between this look's first question and its turn.
      const newer = knownFolders(git);
      read = new Set([...mine].filter((path) => lastTried(newer, path) === lastTried(started.known, path)));
      known = new Map([...newer, ...[...known].filter(([path]) => finished.has(path))]);
    }
    const scan = await scanRemembered(asyncRunner, main, live, trees, { known, now, activity, read, followsMain });
    const listed = new Set(trees.map(({ path }) => path));
    const news = [...scan.folders].filter(([path, facts]) => facts !== NOTHING_KNOWN && (finished.has(path) || facts !== known.get(path)));
    if (turns) rememberFolders(git, now, new Map(news), [...started.known.keys()].filter((path) => !listed.has(path)));
    return scan;
  } finally { turns?.giveBack(); }
}

const lastTried = (known: Known, path: string) => { const { files, unread } = known.get(path) ?? {}; return `${files?.at} ${unread?.at}`; };

function toCheck(trees: readonly Workspace[], known: Known): FolderToCheck[] {
  return trees.filter(({ prunable }) => !prunable).map(({ path, head }) => {
    const { head: at, files, unread } = known.get(path) ?? {};
    return { path, ...(at === head && files && { files }), ...(unread && { unreadAt: unread.at }) };
  });
}

function withReads(known: Known, finished: ReadonlyMap<string, Result<FilesRead>>, at: number, activity: Activities): Known {
  const now = new Map(known);
  for (const [path, read] of finished) now.set(path, afterRead(known.get(path)!, read, at, maybeAtWork(activity, path)));
  return now;
}

function afterRead({ unread: _before, ...facts }: FolderFacts, read: Result<FilesRead>, at: number, busy: boolean): FolderFacts {
  return read.ok ? { ...facts, files: { ...read.value, at, busy } } : { ...facts, unread: { at, why: read.reason } };
}
