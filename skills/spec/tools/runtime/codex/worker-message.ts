import { workerReaders } from "../../commands/crew/worker-readers";
import { pauseIdentity, pendingPause } from "../../crew/run-authority";
import { inputHistory } from "./worker-inputs";
import { reserveMessage, type Authority } from "./worker-message-receipt";
import { digest } from "../../crew/wait-state";
import { observedMessage } from "../../crew/worker-followup";
import { readIfPresent } from "../../claims/atomic-file";
import { claimFile, claimFromRecord } from "../../claims/store";
import { prClaimId } from "../../claims/pr-claim";
import { stateDirIn } from "../../core/git";
import { parseJson } from "../../core/json";
import { checkoutProblem } from "../../crew/worker-progress";
import { workerRpc } from "./worker-rpc";
import { isDeepStrictEqual } from "node:util";
import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { gitAt } from "../../core/git";
import { ownsPrClaim, ownsExecutionClaim } from "../../crew/claim-recovery";
import { withControl } from "../../commands/crew/controller";
import { readReservations } from "../../crew/machine-participants";
import { reservationOf } from "../../crew/reservations-document";
import { startupReceipt } from "../../crew/pickup-evidence";
import { startupResumeProblem } from "../../crew/worker-progress";
import { prepareResume } from "../../crew/resume-admission";
import { readPlansAt } from "../../plan/read-plans";
import { runFileStore, systemCrewDeps, type CrewDeps, type RunFileStore } from "../../crew/deps";
import { pendingLaunches } from "../../crew/ordinary-picks";
import { controllerToken, parseRunFile } from "../../crew/run-state";
import { sameWorker, type WorkerHandle, type OwnedWorker } from "../../crew/worker-ownership";
import { LOCAL_CODEX } from "../sessions";
import { readReleased } from "../../crew/launch-released";
import { closedLaunch } from "../../crew/released-refusal";
import { crewId, type CrewHost } from "../crew-host";
import { assignmentTurns } from "./ordinary-history";
import type { ProbeRpc } from "./probe-rpc";
import { assignedThread, firstInput } from "./worker-handoff";
import { matchesMessage } from "./interactive-message";
import { workerToken } from "./worker-pages";

function babysitterPrefix(handle: WorkerHandle, root: string, revision: string) {
  const { target, checkout } = handle.reservation;
  const request = ["babysit", target.spec, target.id, ...(checkout?.hold ? ["hold"] : [])].join(" ");
  return 'bun "' + root + '/skills/spec/tools/codex.ts" spec "' + request + '" ' + revision + " --";
}

function babysitterContinuation(handle: WorkerHandle, root: string, revision: string) {
  return [
    "Resume your existing PR assignment and claim in the same checkout. Preserve all local work and the original CI timeline.",
    "Use the controller's installed plugin for this continuation. Keep your original assignment and shipping mode.",
    "Read " + root + "/skills/spec/native-entry.md and babysit.md. Use this command prefix for each operation.",
    babysitterPrefix(handle, root, revision),
    ...(handle.reservation.checkout?.hold ? ["Hold for review remains mandatory. Never merge this PR."] : []),
  ].join("\n");
}

export async function checkBabysitterUpdate(rpc: ProbeRpc, handle: WorkerHandle, turn: string, root: string, revision: string) {
  const first = await firstInput(rpc, handle.session.id, turn);
  const text = Array.isArray(first.content) && first.content[0]?.text;
  if (first.type !== "userMessage" || typeof text !== "string"
    || !text.split("\n").includes(babysitterPrefix(handle, root, revision))
    || !matchesMessage(first.content, [{ type: "text", text }, { type: "skill", name: "spec", path: join(root, "skills/spec/SKILL.md") }]))
    throw Error("Use the package selected by the overseer for this babysitter continuation");
}

// By id, because the row that names the worker is gone once its launch is closed.
function refuseClosedWorker(repository: string, id: string) {
  const released = readReleased(realpathSync.native(repository), { source: LOCAL_CODEX, id: id.replace(/^codex-/, "") });
  if (!released.length) return;
  const fact = released.find(launch => launch.fact)?.fact;
  throw Error("Refused: " + (fact ? closedLaunch(fact) : "this worker's launch was closed.") + " Start a new worker instead.");
}

export async function messageWorker(rpc: ProbeRpc, cwd: string, spec: string | undefined, args: string[], host: CrewHost, root: string, deps = systemCrewDeps(workerReaders), expectedAuthority?: string) {
  const [id, text, option] = args;
  const resume = option === "--resume";
  if (!id || !text?.trim() || args.length !== (resume ? 3 : 2)) throw Error("crew message <job-id> <text> [--resume]");
  const store = runFileStore(cwd, deps.runner, spec);
  if (!store.ok) throw Error(store.reason);
  if (resume) refuseClosedWorker(dirname(dirname(dirname(store.value.path))), id);
  const initial = store.value.read() ?? "";
  const controller = controllerToken(initial);
  const decision = pauseIdentity(initial);
  if (expectedAuthority && expectedAuthority !== decision) throw Error("Crew controller changed before delivery");
  const jobs = !resume && host.observe ? await host.observe([id]) : host.agents();
  if (!jobs.ok) throw Error(jobs.reason);
  const failed = jobs.value.find(job => job.id === id && job.identityUnverified);
  if (failed) throw Error("Worker held · " + (failed.waitingFor ?? "identity unavailable"));
  const current = () => {
    const saved = store.value.read();
    const run = saved && parseRunFile(saved);
    if (!run || run.overseer !== crewId(host.own) || run.spec !== spec || run.state !== "running" || pauseIdentity(saved) !== decision || pendingPause(store.value, saved))
      throw Error("Check the current overseer and run before messaging");
    const row = jobs.value.some(job => job.id === id)
      ? pendingLaunches(store.value, saved, deps, run, jobs.value, deps.now().toISOString())?.judged.find(launch => launch.entry.id === id)?.worker : undefined;
    if (row?.state !== "owned" || row.handle.session.source.runtime !== "codex")
      throw Error("No matching Codex worker in this run");
    return row;
  };
  const row = current();
  const { startup, sitter, authority, check } = await deliveryAuthority({
    resume, row, deps, controller, host, store: store.value, id, current,
  });
  const message = startup
    ? "Continue startup in your assigned checkout using the original skill, request and revision. Preserve the existing merge. Refresh context, resolve the failed checks and take the normal phase claim before implementation. Stop on competing ownership.\n" + text
    : resume && sitter ? babysitterContinuation(row.handle, root, host.revision) + "\n" + text : text;
  return deliverWorkerMessage(workerRpc(rpc), row.handle, message, resume, check, resume && sitter ? root : undefined, authority);
}

type Delivery = {
  resume: boolean; row: OwnedWorker; deps: CrewDeps; controller: string;
  host: CrewHost; store: RunFileStore; id: string; current(): OwnedWorker;
};

async function deliveryAuthority({ resume, row, deps, controller, host, store, id, current }: Delivery) {
  const r = row.handle.reservation;
  if (observedMessage(row.handle) === null) throw Error("Delivery unconfirmed. Wait for a crew observation. Do not resend.");
  const sitter = r.target.kind === "babysit";
  const git = gitAt(r.cwd, deps.runner);
  const startup = resume && !sitter && startupReceipt(r);
  const claim = claimFile(stateDirIn(r.repository, "claims"), r.target.spec, sitter ? prClaimId(r.target.id) : r.target.id);
  const prior = readIfPresent(claim);
  const authority: Authority = { controller, runner: deps.runner, store };
  if (resume && !sitter) {
    if (!deps.machine?.automatic) throw Error("Cannot verify machine capacity");
    authority.execution = { directory: deps.machine.directory(r.repository), deps, store };
  }
  let startupHead: string | undefined;
  if (startup) {
    const head = git.out(["rev-parse", "HEAD"]);
    if (!head.ok || !await host.confirm(row.handle)) throw Error("Cannot verify the stopped worker and checkout");
    startupHead = head.value;
  }
  const check = () => {
    if (resume) refuseClosedWorker(r.repository, id);
    if (prior !== readIfPresent(claim) || (prior && claimFromRecord(parseJson(prior))?.sessionId !== id))
      throw Error("Worker claim changed before delivery");
    if (resume && !sitter && !startup) {
      const head = git.out(["rev-parse", "HEAD"]);
      if (!head.ok || checkoutProblem(git, r, false) || !ownsExecutionClaim(git, row, head.value))
        throw Error("Cannot resume without the original worker claim and checkout");
    }
    if (resume && sitter && !ownsPrClaim(git, row.handle)) throw Error("Cannot resume without the original PR claim and checkout");
    if (startup && startupHead) {
      const problem = startupResumeProblem(git, r, readPlansAt(r.cwd, deps, deps.now()), startupHead);
      if (problem) throw Error("Startup resume held · " + problem);
      if (startupReceipt(r) !== startup) throw Error("Startup ownership changed");
      if (readReservations(r.repository)?.filter(w => reservationOf(w).cwd === r.cwd).length !== 1
        || host.sessions.some(s => s.cwd === r.cwd && s.sessionId !== id && s.status !== "idle"))
        throw Error("Another worker may be using the startup checkout");
    }
    if (!sameWorker(current().handle, row.handle)) throw Error("Worker assignment changed before delivery");
  };
  return { startup, sitter, authority, check };
}

export async function deliverWorkerMessage(rpc: ProbeRpc, handle: WorkerHandle, text: string, resume: boolean, check: () => void, root?: string, authority?: Authority) {
  const previous = observedMessage(handle);
  if (previous === null) throw Error("Delivery unconfirmed. Check the next worker observation. Do not resend.");
  const threadId = handle.session.id;
  const turns = await assignmentTurns(rpc, handle);
  const latest = turns[0]!;
  const status = await assignedThread(rpc, handle);
  if (resume) {
    if (latest.unfinished || latest.status === "inProgress" || (status !== "idle" && status !== "notLoaded"))
      throw Error("Check the worker's current turn before resuming");
    if (status === "notLoaded") {
      check();
      const opened = await rpc.request("thread/resume", { threadId, excludeTurns: true });
      if (!opened.ok) throw Error(opened.reason);
      if (await assignedThread(rpc, handle) !== "idle") throw Error("Worker did not resume idle");
    }
  } else if (status !== "active" || latest.status !== "inProgress") {
    throw Error("No active turn to steer. Check the worker's last reply and claim before resuming.");
  }
  const boundary = digest(resume ? [] : await inputHistory(rpc, threadId, latest.id));
  if (!isDeepStrictEqual(turns, await assignmentTurns(rpc, handle))) throw Error("Worker turn changed before delivery");
  check();
  const input = [{ type: "text", text: "Your crew overseer sent this message within the existing assignment and approvals.\n" + text },
    ...(root ? [{ type: "skill", name: "spec", path: join(root, "skills/spec/SKILL.md") }] : [])];
  const execution = authority?.execution;
  const admit = execution && await prepareResume(execution, handle, authority.controller);
  if (admit && (await assignedThread(rpc, handle) !== "idle" || !isDeepStrictEqual(turns, await assignmentTurns(rpc, handle))))
    throw Error("Worker changed during resume admission");
  const submit = () => {
    const record = authority && reserveMessage(authority, handle, turns, input, boundary, resume, previous, check, admit);
    const submitted = () => record?.({ submitted: true });
    const reply = resume ? rpc.request("turn/start", { threadId, input }, submitted)
      : rpc.request("turn/steer", { threadId, input, expectedTurnId: latest.id }, submitted);
    return { record, reply };
  };
  const control = authority?.store ?? execution?.store;
  const pending = control ? await withControl<ReturnType<typeof submit> | undefined>(
    control, control.read(), undefined, submit) : submit();
  if (!pending) throw Error("Crew controller busy");
  const { record, reply } = pending;
  const sent = await reply;
  const ack = sent.ok && isRecord(sent.value) && sent.value;
  const turn = ack && (resume ? isRecord(ack.turn) && ack.turn.id : ack.turnId);
  if (!workerToken(turn) || (resume ? turns.some(t => t.id === turn) : turn !== latest.id))
    throw Error("Delivery unconfirmed. Check the same thread on the next crew observation. Do not resend." + (sent.ok ? "" : " " + sent.reason));
  record?.({ accepted: turn });
  return "Accepted by " + crewId(handle.session) + " · " + (resume ? "resumed" : "steered") + " turn " + turn;
}
