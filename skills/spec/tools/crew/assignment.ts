import { takingPhase } from "../claims/request";
import { samePhase } from "../core/phase-title";
import { isPhaseId, normalizePhaseHint, parseContextRequest } from "../context/request";
import { endedWorkers } from "./closed-work";
import type { LaunchPurpose } from "../context/execute-job";
import { NOBODY_ASKS } from "./run-notes";
import { isSession, occupies, type CrewQuestion, type Crews, type Worker } from "./rules/crews";

// What a crew's worker was sent to do, as the first commands of its session need it.
export interface Assignment {
  spec: string;
  phase: string;
  cwd: string;
  // Whose crew sent it.
  person: string;
  // That crew works on this spec alone.
  ofSpecCrew: boolean;
  // As its folder and its phase stood when it was sent.
  branch?: string;
  head?: string;
  progress?: string;
  sentFor: LaunchPurpose;
  // What the person said to this question before this worker was sent.
  answerTo(question: string): string | undefined;
  // The edits in its folder are its own then.
  hasClaimed: boolean;
  // Whether a session is an ended worker of the same phase in the same folder.
  ended(session: string): boolean;
}

export function assignmentOf({ runs, workers }: Pick<Crews, "runs" | "workers">, worker: Worker & { cwd: string }, questions: readonly CrewQuestion[] = []): Assignment | undefined {
  const { spec, target, cwd, branch, launch = {}, claimedAt, project } = worker;
  const run = runs.find(({ id }) => id === worker.run);
  if (!run) return undefined;
  const { head, progress, mergeBack, review } = launch;
  return { spec, phase: target, cwd, person: run.runner, ofSpecCrew: run.spec === spec, hasClaimed: claimedAt !== undefined,
    ...(branch && { branch }), ...(head && { head }), ...(progress && { progress }),
    sentFor: { ...(mergeBack && { mergeBack }), ...(review && { review }) },
    answerTo: (question) => questions.findLast((asked) => asked.spec === spec && asked.phase === target && asked.text === question
      && asked.answer !== NOBODY_ASKS && (asked.answeredAt ?? Infinity) <= worker.madeAt)?.answer,
    ended: endedWorkers({ ok: true, value: workers.filter((each) => each.project === project) }, { spec, phase: target }, cwd) };
}

// The launch this session works for now.
export const workerOfSession = (workers: readonly Worker[], project: string, session: string): Worker | undefined =>
  workers.find((worker) => worker.project === project && occupies(worker) && isSession(worker, session));

// What a crew sent this session for, when it asks for something else or its launch was closed. It is no direct owner then.
// One that gave its phase back is.
export function sentElsewhere(workers: readonly Worker[], session: string, { name, hint }: { name?: string; hint?: string }): Worker | undefined {
  const named = hint && normalizePhaseHint(hint);
  return workers.findLast((worker) => worker.run !== undefined && worker.kind === "execute" && isSession(worker, session)
    && (occupies(worker) || (worker.state === "ended" && worker.spec === name && (!named || !isPhaseId(named) || samePhase(named, worker.target)))));
}

// The phase a session's first commands are about. They run before it has a claim.
export function startsOn(args: readonly string[]): { spec: string; phase?: string } | undefined {
  const [command, action, spec, phase] = args;
  if (command === "context") {
    const { mode, name, hint } = parseContextRequest(args.slice(1), () => true);
    return mode === "execute" && name && hint ? { spec: name, phase: normalizePhaseHint(hint) } : undefined;
  }
  if (args.length === 2 && command === "join" && action) return { spec: action };
  if (command === "claim") return takingPhase(args);
  return args.length === 4 && command === "trees" && action === "place" && spec && phase ? { spec, phase } : undefined;
}
