// What a session was last seen doing in a folder.
export interface Activity {
  busy: boolean;
  // When its status last changed.
  at: number;
}

export interface FilesChecked {
  at: number;
  // Somebody was at work there, so more edits may have followed.
  busy: boolean;
}

export interface FolderToCheck {
  path: string;
  // Absent: nobody read its files since it is at this commit.
  files?: FilesChecked;
  // When it last couldn't be read.
  unreadAt?: number;
}

// Undefined: nobody knows who is at work, so it may be anybody.
export type Activities = ReadonlyMap<string, Activity> | undefined;

export const LOOK_AGAIN_MS = 60_000;
const TURNS_PER_LOOK = 2;

export const maybeAtWork = (activity: Activities, path: string) => !activity || !!activity.get(path)?.busy;

const lastTried = ({ files, unreadAt = 0 }: FolderToCheck) => Math.max(files?.at ?? 0, unreadAt);

// An edit leaves no trace, and one read keeps every core busy, so folders take turns, whoever waited longest first. One that
// fails goes to the end like the others.
export function waitingLongest(folders: readonly FolderToCheck[], now: number, most = TURNS_PER_LOOK): string[] {
  const waiting = folders.filter((folder) => lastTried(folder) > 0 && now - lastTried(folder) >= LOOK_AGAIN_MS);
  return waiting.toSorted((a, b) => lastTried(a) - lastTried(b)).slice(0, most).map(({ path }) => path);
}

// Those that can't wait: nobody read them at their commit, or work there stopped since. One that couldn't be read costs
// seconds each time, so it is left alone for a while. When nobody knows who is at work, everything else waits for its turn.
export function changedSince(folders: readonly FolderToCheck[], now: number, activity: Activities): string[] {
  return folders.filter((folder) => {
    const { path, files, unreadAt } = folder;
    if (unreadAt !== undefined && unreadAt <= now && now - unreadAt < LOOK_AGAIN_MS) return false;
    return !files || files.at > now || (files.at < now && activity !== undefined && stoppedSince(files, activity.get(path)));
  }).map(({ path }) => path);
}

// Nothing more follows, and what came last nobody saw. A session that closed leaves only `busy` behind.
function stoppedSince(files: FilesChecked, seen: Activity | undefined): boolean {
  return !seen?.busy && (files.busy || (seen !== undefined && seen.at >= files.at));
}
