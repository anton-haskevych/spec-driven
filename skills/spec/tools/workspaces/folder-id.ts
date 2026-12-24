import { lstatSync } from "node:fs";
import { join } from "node:path";

// Which folder this is, whatever its path: one that was deleted and made again is another one. Commits, `git gc` and a
// repair leave its .git entry alone. Undefined: there is none.
export function folderId(folder: string): string | undefined {
  const entry = lstatSync(join(folder, ".git"), { throwIfNoEntry: false });
  return entry && `${entry.ino}-${Math.trunc(entry.birthtimeMs)}`;
}
