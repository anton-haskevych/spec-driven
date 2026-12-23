import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { specRoots } from "../core/spec-folders";

// Size and time of the files a crew's decisions come from. File events came late or never, so the wait compares this.
function stampOf(folder: string, accept: (name: string) => boolean): string[] {
  try {
    return readdirSync(folder).filter(accept).sort().flatMap(name => {
      const file = statSync(join(folder, name), { throwIfNoEntry: false });
      return file ? [join(folder, name) + " " + file.mtimeMs + " " + file.size] : [];
    });
  } catch { return []; }
}

// What a crew decides from and the hub doesn't hold: the notes in its workers' folders.
export function filesStamp(workers: readonly { cwd?: string; spec: string }[]): string {
  const notes = workers.flatMap(({ cwd, spec }) => cwd === undefined ? [] : [...specRoots(cwd)].flatMap((root) => [join(cwd, root, spec), join(cwd, root, spec, "in-flight")]));
  return notes.flatMap((folder) => stampOf(folder, (name) => name.endsWith(".md"))).join("\n");
}
