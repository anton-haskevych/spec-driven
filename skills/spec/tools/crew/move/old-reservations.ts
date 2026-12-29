import { digest } from "../../core/digest";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { launchTitle } from "../../launch/title";
import { crewId } from "../../runtime/identity";
import type { SendAttempt } from "../../runtime/worker-host";
import type { Closing, LaunchFacts, Worker } from "../rules/crews";

// Reads what versions before the hub kept about a worker. It takes whatever it can find in a row and invents nothing.

// A file of the crew's old folder, by its path in it.
export type OldFile = (path: string) => string | undefined;

export interface OldRow {
  worker: Worker;
  // Its name in the old files. The runs give it the id of its crew.
  runFile?: string;
}

export function threadBeforeStart(host: Worker["host"]) {
  switch (host) {
    case "claude": return false;
    case "codex": return true;
  }
}

function oldRuntime(runtime: unknown) {
  switch (runtime) {
    case "claude": case "codex": return runtime;
  }
}

type Fields = Record<string, unknown>;

const text = (value: unknown) => typeof value === "string" && value !== "" ? value : undefined;
const time = (value: unknown) => {
  const at = Date.parse(text(value) ?? "");
  return Number.isFinite(at) ? at : undefined;
};
const fieldsOf = (value: unknown): Fields => isRecord(value) ? value : {};

const INDEPENDENT = "independent/";

interface Identity extends Pick<Worker, "id" | "host" | "kind" | "spec" | "target" | "title"> { run: string }

// Without these nobody can say whose work it is.
function identityOf(row: Fields): Identity | undefined {
  const { kind, spec, id: target } = fieldsOf(row.target);
  const runtime = oldRuntime(fieldsOf(row.source).runtime);
  const id = text(row.launchKey), run = text(row.run), about = text(spec), on = text(target);
  if ((kind !== "execute" && kind !== "babysit") || !runtime || !id || !run || !about || !on) return undefined;
  return { id, run, host: runtime, kind, spec: about, target: on, title: kind === "execute" ? launchTitle(about, kind, on) : `${about} ${kind} ${on}` };
}

const crewOf = (run: string) => run.startsWith(INDEPENDENT) ? {} : { runFile: run };

export function oldReservations(json: string, project: string, file: OldFile, at: number): { rows: OldRow[]; unread: string[] } {
  const { workers } = fieldsOf(parseJson(json));
  if (!Array.isArray(workers)) return { rows: [], unread: ["reservations.json"] };
  const read = workers.map((row) => reservedWorker(fieldsOf(row), project, file, at));
  return { rows: read.filter((row) => row !== undefined), unread: read.flatMap((row, i) => row ? [] : [`worker ${i + 1} in reservations.json`]) };
}

function reservedWorker(row: Fields, project: string, file: OldFile, at: number): OldRow | undefined {
  const handle = fieldsOf(row.handle);
  const reservation = fieldsOf(row.reservation ?? handle.reservation);
  const identity = identityOf(reservation);
  if (!identity) return undefined;
  const { run, ...work } = identity;
  const session = text(fieldsOf(row.session ?? handle.session).id);
  const known = session === undefined ? text(row.backgroundId) : crewId({ id: session, source: { runtime: work.host, key: "" } });
  const checkout = fieldsOf(reservation.checkout);
  // Until it was placed, a row named the clone's own folder.
  const cwd = reservation.cwd === reservation.repository ? undefined : text(reservation.cwd);
  const madeAt = time(reservation.dispatchedAt) ?? tabOpenedAt(run) ?? at;
  const thread = threadBeforeStart(work.host) ? session : undefined;
  const branch = text(checkout.branch), turn = text(handle.turn), digest = text(row.inputDigest), shutdown = text(checkout.shutdown);
  // Codex names a thread before the first message goes out, so a thread alone is no arrival. A session of its own is there already.
  const arrived = known !== undefined && (!threadBeforeStart(work.host) || row.state !== "outcome-unknown" || run.startsWith(INDEPENDENT));
  return {
    ...crewOf(run),
    worker: {
      ...work, project, madeAt, sentAt: madeAt, state: arrived ? "started" : row.state === "starting" ? "starting" : "uncertain",
      ...(cwd && { cwd }), ...(branch && { branch }), launch: launchFacts(reservation, checkout),
      ...(arrived && { session: known }), ...(thread && { thread }), ...(digest && { digest }), ...(turn && { turn }), ...(shutdown && { shutdown }),
      ...receipts(reservation, checkout, file, madeAt),
    },
  };
}

// A tab had the time it was opened in its name (UUIDv7).
function tabOpenedAt(run: string): number | undefined {
  const name = run.slice(INDEPENDENT.length);
  return run.startsWith(INDEPENDENT) && name[14] === "7" ? parseInt(name.slice(0, 13).replace("-", ""), 16) : undefined;
}

function launchFacts({ revision, user }: Fields, checkout: Fields): LaunchFacts {
  const head = text(checkout.head), progress = text(checkout.progress), review = text(checkout.review), plugin = text(revision), person = text(user);
  return { ...(head && { head }), ...(progress && { progress }), ...(checkout.hold === true && { hold: true as const }), ...(review && { review }), ...(plugin && { revision: plugin }), ...(person && { person }) };
}

// What a worker did was kept as one file per fact, named after everything its reservation said.
function receipts(reservation: Fields, checkout: Fields, file: OldFile, at: number): Pick<Worker, "enteredAt" | "claimedAt" | "message"> {
  const { repository, run, generation, launchKey, source, target, cwd } = reservation;
  const name = "briefs/pickup-" + digest([repository, run, generation, launchKey, source, target, cwd, checkout.branch, checkout.head, checkout.progress]);
  const entered = file(name);
  const claimed = file(name + ".claim") !== undefined;
  const message = openMessage(file(name + ".message"));
  return {
    ...((claimed || entered === "entered" || entered?.startsWith("continue ")) && { enteredAt: at }),
    ...(claimed && { claimedAt: at }), ...(message && { message }),
  };
}

// One that somebody has seen arrive left only a digest. One that was only prepared never went out.
function openMessage(json: string | undefined): SendAttempt | undefined {
  const { attempt } = fieldsOf(parseJson(json ?? ""));
  const { resume, turns, boundary, input, accepted, prepared } = fieldsOf(attempt);
  if (prepared === true || typeof resume !== "boolean" || typeof turns !== "string" || typeof boundary !== "string" || typeof input !== "string") return undefined;
  return { resume, turns, boundary, input, ...(typeof accepted === "string" && { accepted }) };
}

export function closedLaunch(json: string, project: string): OldRow | undefined {
  const fact = fieldsOf(parseJson(json));
  const identity = identityOf(fact);
  const leftAt = time(fact.at);
  if (!identity || leftAt === undefined) return undefined;
  const { run, ...work } = identity;
  const cwd = text(fact.cwd), session = text(fact.session), head = text(fact.startHead);
  return {
    ...crewOf(run),
    worker: {
      ...work, project, madeAt: leftAt, state: "ended", leftAt, leftWhy: "closed by its crew", closing: closingOf(fact),
      ...(cwd && { cwd }), ...(session && { session: crewId({ id: session, source: { runtime: work.host, key: "" } }) }), ...(head && { launch: { head } }),
    },
  };
}

function closingOf({ endHead, ownCommits, doneTasks }: Fields): Closing {
  return {
    ...(text(endHead) && { endHead: text(endHead) }), ...(typeof ownCommits === "number" && { ownCommits }),
    ...(Array.isArray(doneTasks) && { doneTasks: doneTasks.filter((id) => typeof id === "string") }),
  };
}
