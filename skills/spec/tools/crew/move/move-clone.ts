import { writeFileSync } from "node:fs";
import { stateDirIn } from "../../core/git";
import type { Result } from "../../core/result";
import { change } from "../../hub/change";
import { read, type Hub } from "../../hub/open";
import { readCrews, saveCrews } from "../crew-store";
import { isSession, nameOf, type Worker } from "../rules/crews";
import { importQuestions } from "../run-notes";
import { crewsInFiles, type OldCrews } from "./old-crews";
import { oldCrewFiles, putAway } from "./old-folder";
import { settled, type Judged } from "./settle";

// Moves the crews of one clone from their old files into the hub. What is on disk says how far it got: the floor file means
// that older versions are stopped, a row in `moves` that the rows are in the hub, missing old files that they were put
// away. So every step can run again, and the next command goes on where one died.

export interface Clone { project: string; commonDir: string }

export interface MovePorts {
  hub: Hub;
  // The session that asks. It runs this version already, so it holds nothing up.
  self?: string;
  claudeHome?: string;
  // Asks the hosts. A worker they were not asked about is missing in the answer.
  judge(workers: readonly Worker[]): Promise<ReadonlyMap<string, Judged>>;
  // Under the lock that keeps every older writer of this clone out.
  exclusively(clone: Clone, work: () => Result<Moved>): Promise<Result<Moved>>;
  now(): number;
}

export type Moved =
  | { kind: "done" }
  | { kind: "moved"; unread: readonly string[] }
  // Workers of the older version still run here.
  | { kind: "waits"; running: readonly string[] };

const FLOOR = "writer-floor.json";
const FLOOR_TEXT = JSON.stringify({ why: "The crews of this repository moved to ~/.spec-driven/hub.sqlite. Sessions that run an older version of the spec-driven plugin stop here. Restart them." }, null, 2) + "\n";

export function wasMoved(hub: Hub, commonDir: string): Result<boolean> {
  return read(hub, (db) => db.query("SELECT 1 FROM moves WHERE common_dir = ? AND move = 'crew'").get(commonDir) !== null);
}

export async function moveClone(clone: Clone, ports: MovePorts): Promise<Result<Moved>> {
  const moved = wasMoved(ports.hub, clone.commonDir);
  if (!moved.ok) return moved;
  if (moved.value) {
    putAway(clone.commonDir);
    return { ok: true, value: { kind: "done" } };
  }
  const files = oldCrewFiles(clone.commonDir);
  const old = crewsInFiles({ ...clone, files, claudeHome: ports.claudeHome, at: ports.now() });
  const judged = await ports.judge(old.workers.flatMap(({ worker, from }) => from === "history" ? [] : [worker]));
  const running = old.workers.filter(({ worker, from }) => from !== "history" && judged.get(worker.id)?.liveness.kind === "running" && !(ports.self !== undefined && isSession(worker, ports.self)));
  if (running.length) return { ok: true, value: { kind: "waits", running: running.map(({ worker }) => nameOf(worker)) } };
  return ports.exclusively(clone, () => {
    // Another command may have moved them meanwhile.
    const now = wasMoved(ports.hub, clone.commonDir);
    if (!now.ok || now.value) return now.ok ? { ok: true, value: { kind: "done" } } : now;
    // An older version may have started something while the hosts were asked.
    if (!sameFiles(files, oldCrewFiles(clone.commonDir))) return { ok: false, reason: "the crews of this repository changed while they were moved. Run this again" };
    writeFileSync(stateDirIn(clone.commonDir, FLOOR), FLOOR_TEXT);
    const saved = save(ports.hub, clone, old, judged, ports.now());
    if (!saved.ok) return saved;
    putAway(clone.commonDir);
    // Nobody has to hear about a clone that never had a crew.
    return { ok: true, value: files.size ? { kind: "moved", unread: old.unread } : { kind: "done" } };
  });
}

function sameFiles(before: ReadonlyMap<string, string>, now: ReadonlyMap<string, string>): boolean {
  return before.size === now.size && [...before].every(([name, text]) => now.get(name) === text);
}

function save(hub: Hub, { project, commonDir }: Clone, old: OldCrews, judged: ReadonlyMap<string, Judged>, now: number): Result<void> {
  return change(hub, (db) => {
    if (db.query("SELECT 1 FROM moves WHERE common_dir = ? AND move = 'crew'").get(commonDir)) return { ok: true, value: undefined, events: [] };
    const before = readCrews(db, [], now);
    const workers = settled(old.workers, judged, before.workers, now);
    saveCrews(db, before, { ...before, runs: [...before.runs, ...old.runs], workers: [...before.workers, ...workers] });
    importQuestions(db, old.questions);
    db.run("INSERT INTO moves (common_dir, move, at) VALUES (?, 'crew', ?)", [commonDir, now]);
    return { ok: true, value: undefined, events: [{ project, kind: "crew-changed", text: "The crews of this repository are in the hub now." }] };
  });
}
