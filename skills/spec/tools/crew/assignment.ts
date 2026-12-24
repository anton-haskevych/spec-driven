import { normalizePhaseHint, parseContextRequest } from "../context/request";
import { endedWorkers } from "./closed-work";
import type { Crews, Worker } from "./rules/crews";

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
  // The edits in its folder are its own then.
  hasClaimed: boolean;
  // Whether a session is an ended worker of the same phase in the same folder.
  ended(session: string): boolean;
}

export function assignmentOf({ runs, workers }: Pick<Crews, "runs" | "workers">, worker: Worker & { cwd: string }): Assignment | undefined {
  const { spec, target, cwd, branch, launch = {}, claimedAt, project } = worker;
  const run = runs.find(({ id }) => id === worker.run);
  if (!run) return undefined;
  const { head, progress } = launch;
  return { spec, phase: target, cwd, person: run.runner, ofSpecCrew: run.spec === spec, hasClaimed: claimedAt !== undefined,
    ...(branch && { branch }), ...(head && { head }), ...(progress && { progress }),
    ended: endedWorkers({ ok: true, value: workers.filter((each) => each.project === project) }, { spec, phase: target }, cwd) };
}

// The phase a session's first commands are about. They run before it has a claim.
export function startsOn(args: readonly string[]): { spec: string; phase?: string } | undefined {
  const [command, action, spec, phase] = args;
  if (command === "context") {
    const { mode, name, hint } = parseContextRequest(args.slice(1), () => true);
    return mode === "execute" && name && hint ? { spec: name, phase: normalizePhaseHint(hint) } : undefined;
  }
  if (args.length === 2 && command === "join" && action) return { spec: action };
  const isTaking = command === "claim" && action === "take", isPlacing = isTaking || (command === "trees" && action === "place");
  // Also when it says how, which a worker may not.
  return (isTaking ? args.filter((arg) => !arg.startsWith("--")) : args).length === 4 && isPlacing && spec && phase ? { spec, phase } : undefined;
}
