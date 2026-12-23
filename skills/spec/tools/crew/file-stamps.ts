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

function noteFolders(repository: string, run: string, specs: ReadonlySet<string>): string[] {
  try {
    return (readReservations(repository) ?? []).map(reservationOf).filter(r => r.run === run && specs.has(r.target.spec)).flatMap(r =>
      [...specRoots(r.cwd)].flatMap(root => [join(r.cwd, root, r.target.spec), join(r.cwd, root, r.target.spec, "in-flight")]));
  } catch { return []; }
}

export function crewFilesStamp(repository: string, run: string, specs: ReadonlySet<string>): string {
  const state = stateDirIn(repository);
  return [
    ...noteFolders(repository, run, specs).flatMap(folder => stampOf(folder, name => name.endsWith(".md"))),
    ...stampOf(state, name => name.startsWith("workspace.legacy-")),
    ...stampOf(join(state, "crew"), name => name === run || name === "reservations.json"),
    ...stampOf(join(state, "claims"), name => name.endsWith(".json") && specs.has(name.split("#")[0]!)),
    ...stampOf(join(state, "outbox"), () => true),
    ...stampOf(join(repository, "refs/spec-board-remote"), () => true),
  ].join("\n");
}
