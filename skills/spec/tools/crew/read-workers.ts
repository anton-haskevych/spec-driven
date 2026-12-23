import { existsSync } from "node:fs";
import type { Result } from "../core/result";
import { openHub, read } from "../hub/open";
import { readCrews } from "./crew-store";
import { oldCrewFiles } from "./move/old-folder";
import type { Crews, Worker } from "./rules/crews";

// The crews and workers of one project with their history, in the order they were made. For whoever only looks, and has no
// crews at hand.
export function crewsOf(commonDir: string, folder?: string): Result<Pick<Crews, "runs" | "workers">> {
  if (!existsSync(commonDir)) return { ok: true, value: { runs: [], workers: [] } };
  const hub = openHub(folder);
  if (!hub.ok) return hub;
  try {
    const found = read(hub.value, (db) => {
      const project = db.query<{ project: string }, [string]>("SELECT project FROM clones WHERE common_dir = ?").get(commonDir)?.project;
      const isMoved = db.query("SELECT 1 FROM moves WHERE common_dir = ? AND move = 'crew'").get(commonDir) !== null;
      const { runs, workers } = readCrews(db, [], 0);
      return { isMoved, runs: runs.filter((run) => run.project === project), workers: workers.filter((worker) => worker.project === project) };
    });
    if (!found.ok) return found;
    const { isMoved, runs, workers } = found.value;
    // Reading moves nothing. The next command that changes something does.
    return isMoved || !oldCrewFiles(commonDir).size ? { ok: true, value: { runs, workers } }
      : { ok: false, reason: "the crews of this repository are still in the files of an older version. The next command that changes something moves them" };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  } finally {
    hub.value.close();
  }
}

export function workersOf(commonDir: string, folder?: string): Result<readonly Worker[]> {
  const crews = crewsOf(commonDir, folder);
  return crews.ok ? { ok: true, value: crews.value.workers } : crews;
}
