import { existsSync } from "node:fs";
import type { Result } from "../core/result";
import { openHub, read } from "../hub/open";
import { readCrews } from "./crew-store";
import { oldCrewFiles, STILL_IN_FILES } from "./move/old-folder";
import type { Worker } from "./rules/crews";

// The workers of one project with their history, in the order they were made. For whoever only looks, and has no crews at
// hand.
export function workersOf(commonDir: string, folder?: string): Result<readonly Worker[]> {
  if (!existsSync(commonDir)) return { ok: true, value: [] };
  const hub = openHub(folder);
  if (!hub.ok) return hub;
  try {
    const found = read(hub.value, (db) => {
      const project = db.query<{ project: string }, [string]>("SELECT project FROM clones WHERE common_dir = ?").get(commonDir)?.project;
      const isMoved = db.query("SELECT 1 FROM moves WHERE common_dir = ? AND move = 'crew'").get(commonDir) !== null;
      return { isMoved, workers: readCrews(db, 0).workers.filter((worker) => worker.project === project) };
    });
    if (!found.ok) return found;
    const { isMoved, workers } = found.value;
    // Reading moves nothing. The next command that changes something does.
    return isMoved || !oldCrewFiles(commonDir).size ? { ok: true, value: workers }
      : { ok: false, reason: STILL_IN_FILES };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  } finally {
    hub.value.close();
  }
}
