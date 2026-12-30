import { existsSync } from "node:fs";
import type { Result } from "../core/result";
import { openHub, read } from "../hub/open";
import { readCrews } from "./crew-store";
import { oldCrewFiles, STILL_IN_FILES } from "./move/old-folder";
import type { Crews, Worker } from "./rules/crews";

// The workers of one project with their history, in the order they were made. For whoever only looks, and has no crews at
// hand.
export function workersOf(commonDir: string, folder?: string): Result<readonly Worker[]> {
  const crews = crewsOf(commonDir, folder);
  return crews.ok ? { ok: true, value: crews.value.workers } : crews;
}

// The same with the crews they belong to.
export function crewsOf(commonDir: string, folder?: string): Result<Pick<Crews, "workers" | "runs">> {
  if (!existsSync(commonDir)) return { ok: true, value: { workers: [], runs: [] } };
  const hub = openHub(folder);
  if (!hub.ok) return hub;
  try {
    const found = read(hub.value, (db) => {
      const project = db.query<{ project: string }, [string]>("SELECT project FROM clones WHERE common_dir = ?").get(commonDir)?.project;
      const isMoved = db.query("SELECT 1 FROM moves WHERE common_dir = ? AND move = 'crew'").get(commonDir) !== null;
      const { workers, runs } = readCrews(db, 0), isOurs = (each: { project: string }) => each.project === project;
      return { isMoved, crews: { workers: workers.filter(isOurs), runs: runs.filter(isOurs) } };
    });
    if (!found.ok) return found;
    const { isMoved, crews } = found.value;
    // Reading moves nothing. The next command that changes something does.
    return isMoved || !oldCrewFiles(commonDir).size ? { ok: true, value: crews }
      : { ok: false, reason: STILL_IN_FILES };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  } finally {
    hub.value.close();
  }
}
