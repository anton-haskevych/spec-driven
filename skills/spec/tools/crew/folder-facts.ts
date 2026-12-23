import { existsSync } from "node:fs";
import { join } from "node:path";
import { digest } from "../core/digest";
import { readTextIfExists } from "../core/files";
import { readInFlight } from "../core/in-flight";
import { specRoots } from "../core/spec-folders";
import { diskReader } from "../core/spec-docs";
import { loadSpecStateFromFiles } from "../core/spec-state";
import { hasBoardBanner } from "../plan/banner";
import type { Facts } from "./wait-state";

// What a worker wrote about its spec in its own folder, and nobody else has yet.
export function fileFacts(facts: Facts, cwd: string, name: string, id: string) {
  for (const root of specRoots(cwd)) {
    const folder = { name, dir: join(cwd, root, name) };
    if (!existsSync(join(folder.dir, "CLAUDE.md"))) continue;
    const joined = hasBoardBanner(readTextIfExists(join(folder.dir, "progress.md")) ?? "");
    const state = joined ? undefined : loadSpecStateFromFiles(folder);
    const notes = state?.inFlight ?? readInFlight(diskReader(folder.dir), []);
    for (const note of notes) facts.set(id + " " + note.file, digest(note.text));
    if (state) for (const phase of state.phases) {
      if (phase.done || phase.deployed) facts.set(id + " phase " + phase.id + " complete", digest(phase.deployed));
    }
  }
}
