import type { Database } from "bun:sqlite";
import { writeFileSync } from "node:fs";
import { stateDirIn } from "../../core/git";
import type { Result } from "../../core/result";
import { change } from "../../hub/change";
import { read, type Hub } from "../../hub/open";
import { isRowRefused } from "../../hub/problems";
import { readCrews, saveCrews } from "../crew-store";
import { heardAbout } from "../heard-note";
import { isSession, nameOf, occupies, type Crews, type Worker } from "../rules/crews";
import { importQuestions, importTold } from "../run-notes";
import { crewsInFiles, type OldCrews } from "./old-crews";
import { crewName, newsOf, notUnderstood, type Brought } from "./news";
import { oldCrewFiles, putAway } from "./old-folder";
import type { OlderWorker } from "./older-workers";
import { settled, settledRuns, type Judged } from "./settle";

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
  // Whether the session that directs a crew is there for sure.
  isOpen(session: string, claudeHome: string | undefined): Promise<boolean>;
  // Under the lock that keeps every older writer of this clone out.
  exclusively(clone: Clone, work: () => Result<Moved>): Promise<Result<Moved>>;
  now(): number;
}

export type Moved =
  | { kind: "done" }
  | { kind: "moved" } & Brought
  // Workers of the older version still run here.
  | { kind: "waits"; running: readonly OlderWorker[] };

const FLOOR = "writer-floor.json";
const FLOOR_TEXT = JSON.stringify({ why: "The crews of this repository moved to ~/.spec-driven/hub.sqlite. Sessions that run an older version of the spec-driven plugin stop here. Restart them." }, null, 2) + "\n";

export function wasMoved(hub: Hub, commonDir: string): Result<boolean> {
  return read(hub, (db) => db.query("SELECT 1 FROM moves WHERE common_dir = ? AND move = 'crew'").get(commonDir) !== null);
}

interface Found {
  files: ReadonlyMap<string, string>;
  old: OldCrews;
  judged: ReadonlyMap<string, Judged>;
  running: OlderWorker[];
}

// Changes nothing, so whoever only looks may ask it too.
export async function lookInFiles(clone: Clone, { claudeHome, self, judge, now }: Pick<MovePorts, "claudeHome" | "self" | "judge" | "now">,
  files = oldCrewFiles(clone.commonDir)): Promise<Found> {
  const old = crewsInFiles({ ...clone, files, claudeHome, at: now() });
  const judged = await judge(old.workers.flatMap(({ worker, from }) => from === "history" ? [] : [worker]));
  const running = old.workers.flatMap(({ worker, from }): OlderWorker[] => {
    const seen = from === "history" || (self !== undefined && isSession(worker, self)) ? undefined : judged.get(worker.id);
    if (seen?.liveness.kind !== "running") return [];
    const { need } = seen;
    return [{ worker, ...((need?.kind === "person" || need?.kind === "turn-ended") && { waitsFor: need }) }];
  });
  return { files, old, judged, running };
}

export async function moveClone(clone: Clone, ports: MovePorts): Promise<Result<Moved>> {
  const moved = wasMoved(ports.hub, clone.commonDir);
  if (!moved.ok) return moved;
  if (moved.value) {
    putAway(clone.commonDir);
    return { ok: true, value: { kind: "done" } };
  }
  const found = await lookInFiles(clone, ports);
  const { files, old, running } = found;
  if (running.length) return { ok: true, value: { kind: "waits", running } };
  const directed = await directedRuns(old, ports);
  return ports.exclusively(clone, () => {
    // Another command may have moved them meanwhile.
    const now = wasMoved(ports.hub, clone.commonDir);
    if (!now.ok || now.value) return now.ok ? { ok: true, value: { kind: "done" } } : now;
    // An older version may have started something while the hosts were asked.
    if (!sameFiles(files, oldCrewFiles(clone.commonDir))) return { ok: false, reason: "the crews of this repository changed while they were moved. Run this again" };
    writeFileSync(stateDirIn(clone.commonDir, FLOOR), FLOOR_TEXT);
    const saved = save(ports.hub, clone, found, directed, ports.now());
    if (!saved.ok) return saved;
    putAway(clone.commonDir);
    return { ok: true, value: files.size ? { kind: "moved", ...saved.value } : { kind: "done" } };
  });
}

async function directedRuns({ runs }: OldCrews, { self, isOpen }: MovePorts): Promise<Set<string>> {
  const asked = await Promise.all(runs.map(async ({ id, state, overseer, home }) =>
    state === "running" && overseer !== undefined && (overseer === self || await isOpen(overseer, home)) ? [id] : []));
  return new Set(asked.flat());
}

function sameFiles(before: ReadonlyMap<string, string>, now: ReadonlyMap<string, string>): boolean {
  return before.size === now.size && [...before].every(([name, text]) => now.get(name) === text);
}

function save(hub: Hub, { project, commonDir }: Clone, { files, old, judged }: Found, directed: ReadonlySet<string>, now: number): Result<Brought> {
  return change<Brought>(hub, (db) => {
    if (db.query("SELECT 1 FROM moves WHERE common_dir = ? AND move = 'crew'").get(commonDir)) return { ok: true, value: { unread: [], unseen: [], paused: [] }, events: [] };
    const before = readCrews(db, now);
    const isNew = isNotIn(before);
    const runs = settledRuns(old.runs.filter(isNew), before.runs, directed, now);
    const workers = settled(old.workers.filter(({ worker }) => isNew(worker)), judged, before.workers, now);
    const closed = new Set(old.workers.flatMap(({ worker, from }) => from === "history" ? [worker.id] : []));
    const refused = oneByOne(db, [
      ...runs.map((run) => ({ name: crewName(run), rows: { runs: [run] }, more() {
        importQuestions(db, old.questions.filter((question) => question.run === run.id));
        importTold(db, run.id, heardAbout(workers.filter((worker) => worker.run === run.id && closed.has(worker.id))));
      } })),
      ...workers.map((worker) => ({ name: nameOf(worker), rows: { workers: [worker] } })),
    ]);
    const unread = [...old.unread, ...refused.map(({ name }) => name)];
    const unseen = workers.filter((worker) => occupies(worker) && judged.get(worker.id)?.liveness.kind !== "running" && !refused.some(({ rows }) => rows.workers?.includes(worker)));
    const worked = new Set(old.runs.filter(({ state }) => state === "running").map(({ id }) => id));
    const brought: Brought = { unread, unseen, paused: runs.filter(({ id, state }) => state === "paused" && worked.has(id)) };
    // Nobody has to hear about a clone that never had a crew.
    db.run("INSERT INTO moves (common_dir, move, at, news) VALUES (?, 'crew', ?, ?)", [commonDir, now, files.size ? newsOf(brought).join("\n") : null]);
    return { ok: true, value: brought, events: [{ project, kind: "crew-changed", text: ["The crews of this repository are in the hub now.", ...notUnderstood(unread)].join(" ") }] };
  });
}

// The hub keeps what it has. It can hold rows of these files already when it was damaged and replaced.
function isNotIn({ runs, workers }: Crews): (row: { id: string }) => boolean {
  const known = new Set([...runs, ...workers].map(({ id }) => id));
  return ({ id }) => !known.has(id);
}

interface Import {
  name: string;
  rows: Partial<Pick<Crews, "runs" | "workers">>;
  more?(): void;
}

const NOBODY: Crews = { runs: [], workers: [], claims: [], queue: { places: [] }, rotations: [] };

// Answers which ones broke a limit of their table. Nobody could go on here if one of them stopped the others.
function oneByOne(db: Database, imports: readonly Import[]): Import[] {
  return imports.filter(({ rows, more }) => {
    try {
      db.transaction(() => { saveCrews(db, NOBODY, { ...NOBODY, ...rows }); more?.(); })();
      return false;
    } catch (error) {
      if (!isRowRefused(error)) throw error;
      return true;
    }
  });
}
