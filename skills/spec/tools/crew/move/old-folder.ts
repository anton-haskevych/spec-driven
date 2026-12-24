import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { errorCode } from "../../claims/atomic-file";
import { stateDirIn } from "../../core/git";
import { RUN_FILE } from "./old-runs";

// The files of one clone that the hub replaces, and where they are kept afterwards.

const CREW = "crew", MACHINE = "crew-machine.json";
export const KEPT = "moved-to-hub";
const RECEIPT = /^(pickup|launch-released)-/;

export const STILL_IN_FILES = "The crews of this repository are still in the files of an older version. The next command that changes something moves them.";

export const namesIn = (dir: string): string[] => {
  try { return readdirSync(dir); }
  catch (error) {
    if (errorCode(error) === "ENOENT") return [];
    throw error;
  }
};

function oldPaths(commonDir: string): string[] {
  const names = namesIn(stateDirIn(commonDir, CREW)).filter((name) => RUN_FILE.test(name) || name === "reservations.json");
  const receipts = namesIn(stateDirIn(commonDir, CREW, "briefs")).filter((name) => RECEIPT.test(name)).map((name) => "briefs/" + name);
  return [...names, ...receipts].map((name) => join(CREW, name));
}

export function oldCrewFiles(commonDir: string): ReadonlyMap<string, string> {
  return new Map(oldPaths(commonDir).map((path) => [path.slice(CREW.length + 1), readFileSync(stateDirIn(commonDir, path), "utf8")]));
}

// Out of the way and not deleted, so whatever wasn't understood can still be looked up. The file that says this clone has
// crews goes last: while it is there, somebody has to finish this.
export function putAway(commonDir: string): void {
  const witnesses = namesIn(stateDirIn(commonDir)).filter((name) => name.startsWith("crew-rows-"));
  for (const name of witnesses) rmSync(stateDirIn(commonDir, name), { force: true });
  for (const path of [...oldPaths(commonDir), MACHINE]) keep(stateDirIn(commonDir), path);
}

// The move may have died before it was done with this.
export const isPutAway = (commonDir: string): boolean => !oldPaths(commonDir).length && !existsSync(stateDirIn(commonDir, MACHINE));

// Two processes may do this at once, so a file that is gone was moved by the other one. One that somebody wrote again never
// replaces what was kept.
export function keep(folder: string, path: string, to = path): void {
  const first = join(folder, KEPT, to);
  const kept = existsSync(first) && existsSync(join(folder, path)) ? `${first}.${crypto.randomUUID()}` : first;
  mkdirSync(dirname(kept), { recursive: true });
  try { renameSync(join(folder, path), kept); }
  catch (error) { if (errorCode(error) !== "ENOENT") throw error; }
}
