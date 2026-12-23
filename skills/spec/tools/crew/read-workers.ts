import type { Result } from "../core/result";
import { crewsInFiles } from "./move/old-crews";
import { oldCrewFiles } from "./move/old-folder";
import type { Worker } from "./rules/crews";

// The workers of one project with their history, in the order they were made. For whoever only looks. The commands still
// write the old files, so they come from there until the crews move.
export function workersOf(commonDir: string): Result<readonly Worker[]> {
  try {
    const { workers, unread } = crewsInFiles({ project: commonDir, commonDir, files: oldCrewFiles(commonDir), at: Date.now() });
    const damaged = unread.filter((name) => name.includes("reservations.json"));
    if (damaged.length) return { ok: false, reason: `can't read ${damaged.join(", ")}` };
    // A line in a run note is no worker by itself.
    return { ok: true, value: workers.flatMap(({ worker, from }) => from === "run note" ? [] : [worker]) };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}
