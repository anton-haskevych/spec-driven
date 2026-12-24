import type { Result } from "../../core/result";
import { clashWith, isSession, nameOf, occupies, sameWork, withWorker, type Closing, type Crews, type Worker } from "./crews";
import { codexThread } from "../../runtime/identity";
import { cameBack, enroll, withoutClaim, type Admission } from "./slots";
import { ended } from "./worker-life";

// A session starts on its phase. Mostly a row waits for it already: a crew sent it there, or a person opened a tab for it.

export interface Entrant extends Required<Pick<Worker, "project" | "host" | "kind" | "spec" | "target" | "title" | "session" | "cwd">>, Pick<Worker, "branch" | "launch"> {
  // For its row, when there is none.
  id: string;
  // How its host lists it. A crew's worker is named after its work.
  listedAs?: string;
  // The turn its first message started, for a Codex worker whose row doesn't know it yet.
  turn?: string;
  // Somebody made sure that the claim on this phase may be taken: its session ended, or a person said so.
  claimIsFree?: true;
}

// An overseer or a crew's worker. It does what it was sent for and takes nothing by itself.
function worksForCrew({ runs, workers }: Crews, session: string): boolean {
  return runs.some(({ state, overseer }) => state !== "finished" && overseer === session)
    || workers.some((worker) => occupies(worker) && worker.run !== undefined && isSession(worker, session));
}

export function enter(crews: Crews, by: Entrant, now: number): Admission {
  const ofCrew = worksForCrew(crews, by.session);
  const there = crews.workers.find((worker) => occupies(worker) && sameWork(worker, by));
  // Somebody resumed its last worker while the new one was being started. That start is not the old session's.
  const isOldWorker = there?.run !== undefined && there.session === undefined && crews.workers.some((worker) => isSession(worker, by.session));
  if (there) return isTheirs(there, by, ofCrew) && !isOldWorker ? takesPlace(crews, there, by, now) : { kind: "refused", reason: `${nameOf(by)} has a worker already` };
  const before = crews.workers.findLast((worker) => worker.state === "ended" && sameWork(worker, by) && isSession(worker, by.session));
  if (!before && ofCrew) return { kind: "refused", reason: `this session works for a crew, and ${nameOf(by)} is not what it was sent for` };
  const { listedAs: _, turn: __, claimIsFree, ...session } = by;
  const ask = (known: Crews) => before ? comesBack(known, before, by, now) : enroll(known, { ...session, enteredAt: now }, now);
  return claimIsFree ? withoutClaim(crews, by, ask) : ask(crews);
}

// Somebody else has its phase now, and it still runs. A person's session goes on with something else. A crew's worker is
// over: its next write is refused, and it keeps others out of its folder until it stops.
export function takenOver(worker: Worker, closing: Closing, now: number): Worker {
  const why = "lost its phase, because the user gave it to another session";
  return worker.run === undefined ? { ...worker, state: "released", leftAt: now, leftWhy: why } : { ...ended(worker, why, { ...closing, takenOver: true }, now), astray: true };
}

// `left` goes and `by` enters in one change. That slot was never free, so nobody who stands in line gets it.
export function enterInstead(crews: Crews, left: Worker, by: Entrant, now: number): Admission {
  const { queue } = crews, admission = enter({ ...withWorker(crews, left), queue: { ...queue, places: [] } }, by, now);
  return admission.kind === "admitted" ? { ...admission, crews: { ...admission.crews, queue } } : admission;
}

// A tab is only a promise, so any session on this computer may keep it. A start whose answer got lost doesn't know its
// session yet, and then the folder has to match, and the thread it was sent to or the name it was given.
export function isTheirs(worker: Worker, { session, host, cwd, listedAs }: Pick<Entrant, "session" | "host" | "cwd" | "listedAs">, ofCrew = false): boolean {
  if (worker.session !== undefined) return isSession(worker, session);
  if (worker.run === undefined) return worker.state === "starting" && !ofCrew;
  if (worker.state !== "uncertain" || worker.host !== host || worker.cwd !== cwd) return false;
  return worker.thread === undefined ? worker.title === listedAs : worker.thread === codexThread(session);
}

function takesPlace(crews: Crews, worker: Worker, { session, cwd, branch, launch, host, turn = worker.turn }: Entrant, now: number): Admission {
  const tab = worker.run === undefined && worker.session === undefined;
  if (!tab && worker.cwd !== cwd) return { kind: "refused", reason: `${nameOf(worker)} belongs in ${worker.cwd ?? "another folder"}` };
  const entered: Worker = { ...worker, state: "started", session, ...(turn !== undefined && { turn }), enteredAt: worker.enteredAt ?? now, ...(tab && { cwd, host, ...(branch && { branch }), ...(launch && { launch }) }) };
  const clash = tab ? clashWith(crews, entered) : undefined;
  return clash ? { kind: "refused", reason: clash } : { kind: "admitted", crews: withWorker(crews, entered), worker: entered };
}

// Somebody resumed it by hand, and it goes on before we noticed.
function comesBack(crews: Crews, before: Worker, { session }: Entrant, now: number): Admission {
  const back = cameBack(crews, { ...before, session });
  if (back.astray) return { kind: "refused", reason: `${nameOf(before)} is not yours any more: its place was taken after you stopped` };
  const worker = { ...back, enteredAt: back.enteredAt ?? now };
  return { kind: "admitted", crews: withWorker(crews, worker), worker };
}

// It has its claim now. Until then an idle worker is one that was told to stop.
export const claimed = (worker: Worker, now: number): Worker => ({ ...worker, claimedAt: worker.claimedAt ?? now });

// A person's session gives its phase back, or never got the claim, and goes on with something else. A crew's worker keeps
// its row when it hands off: it still runs, and what it made is counted at its end.
export function givesBack(worker: Worker, now: number): Result<Worker> {
  if (worker.run !== undefined) return { ok: false, reason: `${nameOf(worker)} belongs to a crew, which closes it` };
  if (worker.state !== "started") return { ok: false, reason: `${nameOf(worker)} is not at work` };
  return { ok: true, value: { ...worker, state: "released", leftAt: now, leftWhy: "gave its phase back" } };
}
