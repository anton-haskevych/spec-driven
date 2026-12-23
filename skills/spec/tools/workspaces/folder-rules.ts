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
}

// Undefined: nobody knows who is at work, so it may be anybody.
export type Activities = ReadonlyMap<string, Activity> | undefined;

const LOOK_AGAIN_MS = 60_000;
const TURNS_PER_LOOK = 2;

export const maybeAtWork = (activity: Activities, path: string) => !activity || !!activity.get(path)?.busy;

// Whose files to read in this look whatever anybody says. An edit leaves no trace, and one read keeps every core busy, so
// folders take turns, whoever waited longest first. Only the folder the command runs in doesn't wait: whoever just edited
// something there wants to see it.
export function turnsNow(folders: readonly FolderToCheck[], now: number, own: string): Set<string> {
  const read = folders.flatMap(({ path, files }) => (files ? [{ path, at: files.at }] : []));
  const waiting = read.filter(({ path, at }) => path !== own && now - at >= LOOK_AGAIN_MS).toSorted((a, b) => a.at - b.at);
  return new Set([...read.filter(({ path }) => path === own), ...waiting.slice(0, TURNS_PER_LOOK)].map(({ path }) => path));
}

// The others that can't wait: nobody read them at their commit, or work there stopped since.
export function changedSince(folders: readonly FolderToCheck[], now: number, activity: Activities): Set<string> {
  return new Set(folders.filter(({ path, files }) => !files || files.at > now || (files.at < now && (!activity || stoppedSince(files, activity.get(path))))).map(({ path }) => path));
}

// Nothing more follows, and what came last nobody saw. A session that closed leaves only `busy` behind.
function stoppedSince(files: FilesChecked, seen: Activity | undefined): boolean {
  return !seen?.busy && (files.busy || (seen !== undefined && seen.at >= files.at));
}
