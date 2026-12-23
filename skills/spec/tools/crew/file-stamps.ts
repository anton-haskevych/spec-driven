import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { stateDirIn } from "../core/git";
import { specRoots } from "../core/spec-folders";
import { readReservations } from "./machine-participants";
import { reservationOf } from "./reservations-document";

// Size and time of the files a crew's decisions come from. File events came late or never, so the wait compares this.
function stampOf(folder: string, accept: (name: string) => boolean): string[] {
  try {
    return readdirSync(folder).filter(accept).sort().flatMap(name => {
      const file = statSync(join(folder, name), { throwIfNoEntry: false });
      return file ? [join(folder, name) + " " + file.mtimeMs + " " + file.size] : [];
    });
  } catch { return []; }
}

// What a crew decides from and the hub doesn't hold yet: notes in its workers' folders, claims, unsent changes and edits.
export function filesStamp(commonDir: string, workers: readonly { cwd?: string; spec: string }[], specs: ReadonlySet<string>): string {
  const state = stateDirIn(commonDir);
  const notes = workers.flatMap(({ cwd, spec }) => cwd === undefined ? [] : [...specRoots(cwd)].flatMap((root) => [join(cwd, root, spec), join(cwd, root, spec, "in-flight")]));
  return [
    ...notes.flatMap((folder) => stampOf(folder, (name) => name.endsWith(".md"))),
    ...stampOf(state, (name) => name.startsWith("workspace.legacy-")),
    ...stampOf(join(state, "claims"), (name) => name.endsWith(".json") && specs.has(name.split("#")[0]!)),
    ...stampOf(join(state, "outbox"), () => true),
  ].join("\n");
}

// The same with the old crew files, which the hub replaces.
export function crewFilesStamp(repository: string, run: string, specs: ReadonlySet<string>): string {
  const workers = readWorkers(repository).filter((row) => row.run === run && specs.has(row.target.spec)).map(({ cwd, target: { spec } }) => ({ cwd, spec }));
  return [filesStamp(repository, workers, specs), ...stampOf(join(stateDirIn(repository), "crew"), (name) => name === run || name === "reservations.json")].join("\n");
}

function readWorkers(repository: string) {
  try { return (readReservations(repository) ?? []).map(reservationOf); } catch { return []; }
}
