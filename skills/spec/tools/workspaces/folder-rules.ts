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
  // Undefined: nobody knows who is at work, so every folder counts as busy.
  activity: ReadonlyMap<string, Activity> | undefined;
  always: ReadonlySet<string>;
}

const LOOK_AGAIN_MS = 60_000;
const OLDEST_PER_LOOK = 2;

// Whose files to read now. An edit by hand leaves no trace, so each look also takes the folders nobody checked for longest.
export function foldersToCheck(folders: readonly FolderToCheck[], { now, activity, always }: CheckRequest): Set<string> {
  const chosen = new Set<string>();
  const others: { path: string; at: number }[] = [];
  for (const { path, files } of folders) {
    const seen = activity?.get(path);
    if (!activity || !files || always.has(path) || files.busy || files.at > now || seen?.busy || (seen && seen.at >= files.at)) chosen.add(path);
    else if (now - files.at >= LOOK_AGAIN_MS) others.push({ path, at: files.at });
  }
  for (const { path } of others.toSorted((a, b) => a.at - b.at).slice(0, OLDEST_PER_LOOK)) chosen.add(path);
  return chosen;
}
