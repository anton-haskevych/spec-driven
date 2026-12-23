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

export interface CheckRequest {
  now: number;
  // Undefined: nobody knows who is at work, so every folder is read.
  activity: ReadonlyMap<string, Activity> | undefined;
  // The folder the command runs in. Whoever just edited something there wants to see it.
  own: string;
}

const LOOK_AGAIN_MS = 60_000;
const TURNS_PER_LOOK = 2;

// Whose files to read now. One read keeps every core busy, so most folders wait for their turn, also those with a session
// at work. The board says how long the longest has waited.
export function foldersToCheck(folders: readonly FolderToCheck[], { now, activity, own }: CheckRequest): Set<string> {
  const chosen = new Set<string>();
  const waiting: { path: string; at: number }[] = [];
  for (const { path, files } of folders) {
    if (!activity || !files || path === own || files.at > now || stoppedSince(files, activity.get(path))) chosen.add(path);
    else if (now - files.at >= LOOK_AGAIN_MS) waiting.push({ path, at: files.at });
  }
  for (const { path } of waiting.toSorted((a, b) => a.at - b.at).slice(0, TURNS_PER_LOOK)) chosen.add(path);
  return chosen;
}

// Nothing more follows, and what came last nobody saw. A session that closed leaves only `busy` behind.
function stoppedSince(files: FilesChecked, seen: Activity | undefined): boolean {
  return !seen?.busy && (files.busy || (seen !== undefined && seen.at >= files.at));
}
