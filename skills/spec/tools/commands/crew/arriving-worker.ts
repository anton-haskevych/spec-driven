import { samePhase } from "../../core/phase-title";
import { realpathSync } from "node:fs";
import type { Entering } from "../../claims/phase-places";
import { takingPhase, WORKER_CHOICE_REFUSAL } from "../../claims/request";
import { gitAt, gitCommonDir } from "../../core/git";
import type { Result } from "../../core/result";
import { lookAfterOne } from "../../crew/actions/tick";
import { assignmentOf, startsOn, type Assignment } from "../../crew/assignment";
import { crewAction } from "../../crew/crew-actions";
import type { CrewDeps } from "../../crew/deps";
import { ownEndInTheWay, ownershipCheck } from "../../crew/ownership-check";
import type { ProjectCrews } from "../../crew/project-crews";
import { questionsOf } from "../../crew/run-notes";
import { isSession, nameOf as workOf, occupies, type Worker } from "../../crew/rules/crews";
import { workerRow } from "../../crew/actions/worker-row";
import { hostIn } from "../../crew/worker-observer";
import { knownWorker } from "../../crew/worker-identity";
import { isTheirs } from "../../crew/rules/entering";
import { firstWriteOf } from "../../crew/write-command";
import { openHub } from "../../hub/open";
import { leftInFiles } from "../../old-files/claims-and-changes";
import { appOf } from "../../runtime/identity";
import { changesNothing, dispatchGuarded, onlyLooks } from "../../runtime/write-guard";
import { ownSessionId, sessionRefOf } from "../../sessions/own";
import { crewWorkers } from "./crew-workers";
import type { CrewsAtHand } from "./open-crews";
import { withCrews, type Reach } from "./prepare-crews";
import { placesInHub } from "./phase-places";
import { executionDeps } from "./runtime";

// The first commands of a worker that its crew sent to this folder. It has no claim yet, and mostly its own row doesn't
// know its session.
export interface Arrival {
  assignment: Assignment;
  // Still what it was sent for. Asked right before it writes.
  current(): boolean;
  enter(): Promise<Result<void>>;
}

type Placed = Worker & { cwd: string };

export function arrivingWorker(crews: ProjectCrews, cwd: string, args: readonly string[], deps: CrewDeps): Arrival | undefined {
  const about = startsOn(args), session = ownSessionId(deps.env);
  if (!about || !session) return undefined;
  const { store, project } = crews;
  const isHere = (worker: Worker): worker is Placed => worker.project === project && worker.run !== undefined && worker.kind === "execute" && worker.cwd === cwd
    && occupies(worker) && worker.spec === about.spec && (about.phase === undefined || samePhase(worker.target, about.phase));
  const here = () => store.read().workers.find(isHere);
  const worker = here();
  // Its host is asked for its name only when nothing else can tell whose row this is.
  const name = worker?.session === undefined && worker?.thread === undefined ? nameOf(session, deps) : undefined;
  const isOwn = (row: Worker | undefined) => row !== undefined && isTheirs(row, { session, cwd, host: appOf(session), ...(name && { listedAs: name }) });
  if (!worker || !isOwn(worker)) return undefined;
  const asked = questionsOf(crews.hub, worker.run ?? "");
  const assignment = assignmentOf(store.read(), worker, asked.ok ? asked.value : []);
  if (!assignment) return undefined;
  const who: Entering = { spec: worker.spec, phase: worker.target, session, cwd, ...(name && { name }) };
  return {
    assignment,
    current() { const now = here(); return now?.id === worker.id && isOwn(now); },
    enter: () => placesInHub(crews, cwd, deps).enter(who),
  };
}

function nameOf(session: string, { liveSessions }: CrewDeps): string | undefined {
  const sessions = liveSessions();
  return sessions.ok ? sessions.value.find(({ sessionId }) => sessionId === session)?.name : undefined;
}

// They write to the clone, but what they need from its crews they can do without.
const READS = ["context", "lessons"];

export function reachOf(args: readonly string[]): Reach {
  const [command = "", action] = args;
  if ((command === "crew" && crewAction(action)?.facts.startsWork) || (command === "launch" && action === "execute") || takingPhase(args)) return "every clone";
  const looks = onlyLooks(args) || (READS.includes(command) && !startsOn(args)) || (command === "crew" && action === undefined);
  return looks ? "nothing" : "own clone";
}

// Every command of a session. One that only looks opens the crews itself when it needs them.
export function dispatchForSession(root: string, args: readonly string[], act: (given: CrewsAtHand & Dispatched) => Promise<string>, deps: CrewDeps = executionDeps(), options?: Parameters<typeof withCrews>[4]): Promise<string> {
  if (reachOf(args) === "nothing") tellWhatIsLeft(root, deps, options?.tell);
  if (changesNothing(root, args, deps.runner)) return act({ deps });
  return withCrews(root, deps, reachOf(args), (crews) => dispatchWithCrews(crews, root, args, deps, (given) => act({ crews, deps, ...given })), options);
}

// Whoever only looks moves nothing out of old files, and would take what is in them for lost.
function tellWhatIsLeft(root: string, { runner }: CrewDeps, tell: (line: string) => void = console.error): void {
  const common = gitCommonDir(gitAt(root, runner)), left = common.ok ? leftInFiles(openHub, common.value) : undefined;
  if (left) tell(left);
}

// What a command gets from the dispatch.
export interface Dispatched {
  assignment?: Assignment;
  // The command ended its session.
  ended?(): Promise<void>;
}

// Runs a command that may change something. A worker that was given up and goes on, because somebody resumed it or its
// start came late, first gets its place back when nobody took it.
export async function dispatchWithCrews(crews: ProjectCrews, cwd: string, args: readonly string[], deps: CrewDeps, act: (given: Dispatched) => Promise<string>): Promise<string> {
  const { store, project } = crews;
  const session = ownSessionId(deps.env), own = session === undefined ? undefined : sessionRefOf(session);
  const reads = { runner: deps.runner, workers: () => ({ ok: true, value: store.read().workers.filter((worker) => worker.project === project) } as const) };
  const givenUp = ownEndInTheWay(cwd, firstWriteOf(args), own, reads)(realpathSync.native(crews.commonDir)) ?? (session && leftHere(store.read().workers, session, cwd, args));
  const choice = takingPhase(args)?.word;
  if (session && givenUp && !choice) await lookAfterOne({ store, by: session, workers: crewWorkers(crews, cwd, deps) }, givenUp);
  const unknown = session && !choice && await turnUnknown(crews, session, cwd, deps);
  if (unknown) throw Error(`writer protection: ${args.slice(0, 2).join(" ")} · ${unknown}`);
  const arrival = arrivingWorker(crews, cwd, args, deps);
  const refuses = ownershipCheck(cwd, args, own, reads);
  return dispatchGuarded(cwd, args, deps.runner, async () => {
    if (choice && session && (arrival || store.read().workers.some(worker =>
      worker.run !== undefined && occupies(worker) && isTheirs(worker, { session, cwd, host: appOf(session) })))) return WORKER_CHOICE_REFUSAL;
    const entered = await arrival?.enter();
    if (entered && !entered.ok) throw Error(`writer protection: ${args.slice(0, 2).join(" ")} · ${entered.reason}`);
    return act({ ...(arrival && { assignment: arrival.assignment }), async ended() { if (session) await saveEndProof(crews, session, deps); } });
  }, { refusal: (stateDir) => refuses(stateDir) ?? (arrival && !arrival.current() ? "the crew gave this work to somebody else" : undefined) });
}

// The answer to its own start got lost. Codex knows a worker by the turn its first message started, so its thread is asked
// for that turn before anything else, and again with the next command when it doesn't answer.
async function turnUnknown(crews: ProjectCrews, session: string, cwd: string, deps: CrewDeps): Promise<string | undefined> {
  const { store, project } = crews;
  const mine = () => store.read().workers.find((worker) => worker.project === project && worker.thread !== undefined && worker.state === "uncertain" && isTheirs(worker, { session, cwd, host: appOf(session) }));
  const worker = mine();
  if (!worker) return undefined;
  const { ran } = await lookAfterOne({ store, by: session, workers: crewWorkers(crews, cwd, deps) }, worker);
  if (!mine()) return undefined;
  return `the start of the worker on ${workOf(worker)} isn't confirmed yet${"reason" in ran ? ` (${ran.reason})` : ""}. Nothing was changed. Run this again in a moment`;
}

// Its hand-off ends the session, and later nobody may be able to see that its helpers stopped too.
export async function saveEndProof({ store, project }: ProjectCrews, session: string, deps: CrewDeps): Promise<void> {
  const worker = store.read().workers.find((each) => each.project === project && each.run !== undefined && occupies(each) && isSession(each, session));
  const shutdown = worker && await hostIn(deps, worker).endProof?.(knownWorker(worker)).catch(() => undefined);
  if (!worker || shutdown === undefined) return;
  const row = workerRow(store, session, worker.id), now = row.read();
  if (now) row.save(now, { ...now, shutdown });
}

// A start that was given up knows no session. Its host says whether it is this one.
function leftHere(workers: readonly Worker[], session: string, cwd: string, args: readonly string[]): Worker | undefined {
  const about = startsOn(args);
  return about && workers.findLast((worker) => !occupies(worker) && worker.state !== "released" && worker.run !== undefined && worker.cwd === cwd && worker.spec === about.spec
    && (about.phase === undefined || samePhase(worker.target, about.phase)) && (worker.session === undefined ? worker.sentAt !== undefined : isSession(worker, session)));
}
