import type { Result } from "../core/result";
import type { Approval, CloudNative, SendAttempt, SendLookup, StartLookup, WorkerHost } from "../runtime/worker-host";
import type { HostFacts } from "../runtime/liveness";
import { reportFor, readReport, type CloudCommit, type CloudReport } from "./rules/cloud-report";
import { hasPushed, isQuiet, isTooLate, waitsForUs, type PushedBranch } from "./rules/cloud-times";
import type { CrewStore } from "./actions/worker-row";
import { occupies, withWorker, type Worker } from "./rules/crews";

export interface CloudSight {
  // As the last round saw it.
  branch(worker: Worker): Result<PushedBranch>;
  commits(worker: Worker, tip: string): Result<CloudCommit[]>;
}

interface Pushed { branch: PushedBranch; report?: CloudReport }

const unknown = (reason: string) => ({ kind: "unknown", reason } as const);

function cloudSession(host: CloudNative, worker: Worker, trailer?: string) {
  const raw = worker.cloud?.session;
  return raw !== undefined ? host.session(raw) : trailer && host.trailer?.(trailer);
}

export function cloudReference(host: CloudNative, worker: Worker, trailer?: string) {
  const session = cloudSession(host, worker, trailer);
  return session && host.reference(session);
}

export function observedCloud(host: CloudNative, worker: Worker, sight?: CloudSight, change?: CrewStore["change"], now = Date.now): WorkerHost {
  const approval: Approval = (session, turn, waiting) => {
    change?.(crews => {
      const row = crews.workers.find(each => each.id === worker.id);
      if (!row || !occupies(row) || row.cloud?.session !== session || row.cloud.turn !== turn || !!row.cloud.waitingFor === waiting)
        return { ok: false, reason: "no change to this turn" };
      const { waitingFor: _, ...cloud } = row.cloud;
      const update = waiting ? { waitingFor: "approval or user input in " + host.reference(session) } : { resolvedAt: now() };
      return { ok: true, value: withWorker(crews, { ...row, cloud: { ...cloud, ...update } }) };
    });
  };
  const pushed = (): Result<Pushed> => sight ? readPushed(worker, sight) : { ok: false, reason: "no cloud branch reader" };
  const address = () => {
    if (worker.cloud?.session !== undefined) return cloudSession(host, worker);
    const seen = pushed();
    return seen.ok ? cloudSession(host, worker, seen.value.report?.session) : undefined;
  };
  return {
    name: host.name,
    start(request, gate, receipt) {
      return host.start(request, gate, receipt && ((session, turn) => {
        const conflict = receipt(session, turn);
        if (!conflict || !change) return conflict;
        const updated = change(crews => {
          const current = crews.workers.find(row => row.id === worker.id);
          if (current?.state !== "started" || current.cloud?.turn !== turn || current.cloud.session) return { ok: false, reason: conflict };
          return { ok: true, value: withWorker(crews, { ...current, cloud: { ...current.cloud, session } }) };
        });
        return updated.ok ? undefined : updated.reason;
      }), approval);
    },
    async stop({ title }) {
      const id = address();
      return id ? host.stop({ id, title, cloudTurn: worker.cloud?.turn }) : { ok: false, reason: "no verified cloud session" };
    },
    find: async (_, exited) => foundStart(host, worker, pushed(), exited),
    list: async (known) => known.map(({ id }) => ({ id, facts: factsOf(host.name, worker, pushed), ...(worker.cloud?.waitingFor && { waitingFor: worker.cloud.waitingFor }) })),
    findSend: async (_, attempt) => foundMessage(worker, attempt, pushed()),
    lastWords: async () => { const seen = pushed(); return seen.ok ? seen.value.report?.lastBody : undefined; },
    async send({ title }, message, gate) {
      const session = address();
      return session === undefined ? { kind: "not-delivered", reason: "no verified cloud session" } : host.send({ id: session, title, cloudTurn: worker.cloud?.turn }, message, gate, approval);
    },
  };
}

export function readPushed(worker: Worker, { branch, commits }: CloudSight): Result<Pushed> {
  const seen = branch(worker);
  if (!seen.ok) return seen;
  if (!hasPushed(worker, seen.value)) return { ok: true, value: { branch: seen.value } };
  const own = commits(worker, seen.value.tip!);
  return own.ok ? { ok: true, value: { branch: seen.value, report: readReport(own.value, reportFor(worker, [])) } } : own;
}

function foundStart(host: CloudNative, worker: Worker, seen: Result<Pushed>, exited: boolean): StartLookup {
  if (!seen.ok) return unknown(seen.reason);
  const { branch, report } = seen.value;
  if (report) return { kind: "found", worker: { id: cloudSession(host, worker, report.session) ?? "" } };
  return exited && isTooLate(worker, branch) ? { kind: "absent" } : unknown("nothing was pushed since it was sent, and it can still arrive");
}

function foundMessage(worker: Worker, { number }: SendAttempt, seen: Result<Pushed>): SendLookup {
  if (!seen.ok) return unknown(seen.reason);
  const { branch, report } = seen.value;
  if (report && number !== undefined && (number === worker.cloud?.question?.answerNumber ? report.answerConfirmed : report.acknowledged >= number)) return { kind: "found" };
  // A push without the confirmation says nothing: it reads messages between its turns.
  return isTooLate(worker, branch) ? { kind: "absent" } : unknown("no commit confirms it yet");
}

function factsOf(runtime: CloudNative["name"], worker: Worker, pushed: () => Result<Pushed>): HostFacts {
  const unread = (reason: string): HostFacts => ({ runtime, pushes: { unread: reason } });
  if (!occupies(worker)) return unread("nobody reads its branch any more");
  const seen = pushed();
  if (!seen.ok) return unread(seen.reason);
  const { branch, report } = seen.value;
  if (!branch.readAt) return unread("origin was not asked about its branch yet");
  if (!isQuiet(worker, branch) || (report && worker.cloud && waitsForUs(worker.cloud, branch.tip!, report))) return { runtime, pushes: "recent" };
  return unread(report ? "nothing was pushed for 45 minutes" : "nothing was pushed since it was started");
}
