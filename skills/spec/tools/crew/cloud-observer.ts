import type { Result } from "../core/result";
import type { SendAttempt, SendLookup, StartLookup, WorkerHost } from "../runtime/worker-host";
import type { HostFacts } from "../runtime/liveness";
import { readReport, type CloudCommit, type CloudReport } from "./rules/cloud-report";
import { hasPushed, isQuiet, isTooLate, type PushedBranch } from "./rules/cloud-times";
import { occupies, type Worker } from "./rules/crews";

// The half of the cloud host that knows what became of a worker. Nobody can ask Claude's cloud, so its branch answers.

export interface CloudSight {
  // As the last round saw it.
  branch(worker: Worker): Result<PushedBranch>;
  commits(worker: Worker, tip: string): Result<CloudCommit[]>;
}

interface Pushed { branch: PushedBranch; report?: CloudReport }

const unknown = (reason: string) => ({ kind: "unknown", reason } as const);

// `host` starts sessions and writes to them, and names them as Claude does.
export function observedCloud(host: WorkerHost, worker: Worker, sight: CloudSight): WorkerHost {
  const pushed = () => readPushed(worker, sight);
  return {
    ...host,
    find: async () => foundStart(worker, pushed()),
    list: async (known) => known.map(({ id }) => ({ id, facts: factsOf(worker, pushed) })),
    findSend: async (_, attempt) => foundMessage(worker, attempt, pushed()),
    lastWords: async () => { const seen = pushed(); return seen.ok ? seen.value.report?.lastBody : undefined; },
    async send({ title }, message, gate) {
      const session = worker.cloud?.session ?? nameSaid(pushed());
      return session === undefined ? { kind: "not-delivered", reason: "nobody knows how Claude calls its session" } : host.send({ id: session, title }, message, gate);
    },
  };
}

export function readPushed(worker: Worker, { branch, commits }: CloudSight): Result<Pushed> {
  const seen = branch(worker);
  if (!seen.ok) return seen;
  if (!hasPushed(worker, seen.value)) return { ok: true, value: { branch: seen.value } };
  const own = commits(worker, seen.value.tip!);
  // Which tasks there are doesn't matter here.
  return own.ok ? { ok: true, value: { branch: seen.value, report: readReport(own.value, { phase: worker.target, phases: [] }) } } : own;
}

// Its machine names the session in another way than the commands take it.
const asCommandsNameIt = (session = "") => session.replace(/^cse_/, "session_");

// Its first commit can say what nobody heard at its start.
const nameSaid = (seen: Result<Pushed>) => seen.ok && seen.value.report?.session ? asCommandsNameIt(seen.value.report.session) : undefined;

function foundStart(worker: Worker, seen: Result<Pushed>): StartLookup {
  if (!seen.ok) return unknown(seen.reason);
  const { branch, report } = seen.value;
  if (report) return { kind: "found", worker: { id: asCommandsNameIt(report.session) } };
  return isTooLate(worker, branch) ? { kind: "absent" } : unknown("nothing was pushed since it was sent, and it can still arrive");
}

function foundMessage(worker: Worker, { number }: SendAttempt, seen: Result<Pushed>): SendLookup {
  if (!seen.ok) return unknown(seen.reason);
  const { branch, report } = seen.value;
  if (report && number !== undefined && report.acknowledged >= number) return { kind: "found" };
  // A push without the confirmation says nothing: it reads messages between its turns.
  return isTooLate(worker, branch) ? { kind: "absent" } : unknown("no commit confirms it yet");
}

function factsOf(worker: Worker, pushed: () => Result<Pushed>): HostFacts {
  const unread = (reason: string): HostFacts => ({ runtime: "claude-cloud", pushes: { unread: reason } });
  if (!occupies(worker)) return unread("nobody reads its branch any more");
  const seen = pushed();
  if (!seen.ok) return unread(seen.reason);
  const { branch, report } = seen.value;
  if (!branch.readAt) return unread("origin was not asked about its branch yet");
  if (!isQuiet(worker, branch) || waitsForUs(worker, branch, report)) return { runtime: "claude-cloud", pushes: "recent" };
  return unread("nothing was pushed for 45 minutes");
}

// It asked something, or it said "done" and heard nothing about that yet.
function waitsForUs({ cloud }: Worker, { tip }: PushedBranch, report?: CloudReport): boolean {
  if (report?.state.kind === "parked") return true;
  const saidDone = report?.state.kind === "done" || report?.doneTooEarly === true;
  return saidDone && !cloud?.returned?.some((each) => each.tip === tip && each.message !== undefined);
}
