import { traitsOf } from "../host-traits";
import { isPhaseId } from "../../context/request";
import { launchTitle } from "../../launch/title";
import { isSession, sameWork, type CrewQuestion, type CrewRun, type Worker } from "../rules/crews";
import { closedLaunch, oldReservations, type OldRow } from "./old-reservations";
import { oldRun, RUN_FILE, type OldRun } from "./old-runs";

// Everything one clone's old crew files say, as the rows the hub keeps. A later release deletes this folder.

export interface OldFiles {
  project: string;
  commonDir: string;
  // By their path in the clone's crew folder.
  files: ReadonlyMap<string, string>;
  // Claude's folder that all of them were started from. The old files name it once for the computer.
  claudeHome?: string;
  // When they were read. A row that doesn't say when it was made is from now.
  at: number;
}

export interface OldWorker {
  worker: Worker;
  // A reservation holds its place until its end is proven. A line in a run note holds one only while its worker runs.
  // The rest is history.
  from: "reservation" | "run note" | "history";
}

export interface OldCrews {
  runs: CrewRun[];
  workers: OldWorker[];
  questions: ({ run: string } & CrewQuestion)[];
  // What couldn't be read, by name.
  unread: string[];
}

const RELEASED = /^briefs\/launch-released-.+\.json$/;

export function crewsInFiles({ files, project, commonDir, claudeHome, at }: OldFiles): OldCrews {
  const named = [...files].filter(([name]) => RUN_FILE.test(name)).sort(([a], [b]) => a < b ? -1 : 1);
  const notes = named.map(([name, note]) => ({ name, note: oldRun(name, note, { project, commonDir }) }));
  const inItsCrew = ({ runFile, worker }: OldRow): Worker => {
    const run = notes.find(({ name }) => name === runFile)?.note?.run.id;
    return run === undefined ? worker : { ...worker, run };
  };
  const closed = [...files].filter(([name]) => RELEASED.test(name)).map(([name, json]) => ({ name, row: closedLaunch(json, project) }));
  const history = uniqueById(closed.flatMap(({ row }) => row ? [inItsCrew(row)] : []));
  const json = files.get("reservations.json");
  const reserved = json === undefined ? { rows: [], unread: [] } : oldReservations(json, project, (path) => files.get(path), at);
  // One launch in two files was closed, and only the last step of closing it is missing.
  const reservations = uniqueById(reserved.rows.map(inItsCrew)).filter(({ id }) => !history.some((row) => row.id === id));
  const crews = notes.flatMap(({ note }) => note ? [note] : []);
  const launched = crews.flatMap(({ launched }) => launched).filter((row) => ![...reservations, ...history].some((other) => sameLaunch(row, other)));
  const workers = [...history, ...reservations, ...uniqueById(launched)].sort((a, b) => a.madeAt - b.madeAt);
  const from = (worker: Worker): OldWorker["from"] => history.includes(worker) ? "history" : reservations.includes(worker) ? "reservation" : "run note";
  return {
    runs: crews.map(({ run }) => ({ ...run, ...(claudeHome !== undefined && { home: claudeHome }) })),
    workers: [...workers.map((worker) => ({ worker: startedIn(claudeHome, begun(worker)), from: from(worker) })), ...uniqueById(crews.flatMap((crew) => decided(crew, workers, at))).map((worker) => ({ worker, from: "history" as const }))],
    questions: crews.flatMap(({ run, questions }) => questions.map((question) => ({ run: run.id, ...question }))),
    unread: [...notes.flatMap(({ name, note }) => note ? note.unread : [name]), ...closed.flatMap(({ name, row }) => row ? [] : [name]), ...reserved.unread],
  };
}

// The files mostly don't say whether it began. One that didn't would count as told to stop, and its phase as given up.
const begun = (worker: Worker): Worker => worker.state === "started" ? { enteredAt: worker.madeAt, ...worker } : worker;

const startedIn = (home: string | undefined, worker: Worker): Worker =>
  home !== undefined && traitsOf(worker).hasFolders ? { ...worker, launch: { ...worker.launch, home } } : worker;

const uniqueById = (rows: readonly Worker[]) => [...new Map(rows.map((row) => [row.id, row])).values()];

// A start whose answer got lost has no session yet in its reservation, and the run note may know it already.
function sameLaunch(launched: Worker, other: Worker): boolean {
  if (other.session !== undefined && launched.session !== undefined) return isSession(launched, other.session) || isSession(other, launched.session);
  return other.session === undefined && other.run === launched.run && sameWork(other, launched);
}

// What a person decided about a phase, or which review was answered, was a line of its own. The hub reads it from the
// last worker of the phase, so each line becomes one that ended.
function decided({ run, again, reviews }: OldRun, workers: readonly Worker[], at: number): Worker[] {
  const { project } = run;
  const ended = (kind: Worker["kind"], spec: string, target: string, why: string, rest: Partial<Worker>): Worker => ({
    id: `${run.id} ${why} ${spec} ${target}`, project, run: run.id, host: "claude", kind, spec, target, title: launchTitle(spec, kind, target),
    madeAt: at, state: "ended", leftAt: at, leftWhy: why, ...rest,
  });
  const goesOn = again.filter(({ spec, phase }) => {
    const last = workers.findLast((worker) => sameWork(worker, { project, kind: "execute", spec, target: phase }));
    return !last?.closing;
  });
  const answered = reviews.filter(({ text }, i) => reviews.findIndex((other) => other.text === text) === i && !workers.some(({ launch }) => launch?.review === text));
  return [
    ...answered.map(({ text, spec, target }) => ended(isPhaseId(target) ? "execute" : "babysit", spec, target, text, { launch: { review: text }, madeAt: run.startedAt, leftAt: run.startedAt })),
    // What lies in its folder belongs to whoever goes on.
    ...goesOn.map(({ spec, phase, cwd }) => ended("execute", spec, phase, "offered again", cwd === undefined ? {} : { cwd, closing: {} })),
  ];
}
