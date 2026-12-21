import { workerRpc } from "./worker-rpc";
import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { gitAt } from "../../core/git";
import { ownsPrClaim, recoverableClaim } from "../../crew/claim-recovery";
import { machineFree } from "../../crew/machine";
import { readReservations } from "../../crew/machine-participants";
import { reservationOf } from "../../crew/reservations-document";
import { startupReceipt } from "../../crew/pickup-evidence";
import { startupResumeProblem } from "../../crew/worker-progress";
import { observeRoom } from "../../commands/crew/readiness";
import { readPlansAt } from "../../plan/read-plans";
import { runFileStore, systemCrewDeps } from "../../crew/deps";
import { pendingLaunches } from "../../crew/ordinary-picks";
import { parseRunFile } from "../../crew/run-state";
import { sameWorker, type WorkerHandle } from "../../crew/worker-ownership";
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

export async function messageWorker(rpc: ProbeRpc, cwd: string, spec: string | undefined, args: string[], host: CrewHost, root: string, deps = systemCrewDeps()) {
  const [id, text, option] = args;
  const resume = option === "--resume";
  if (!id || !text?.trim() || args.length !== (resume ? 3 : 2)) throw Error("crew message <job-id> <text> [--resume]");
  const store = runFileStore(cwd, deps.runner, spec);
  if (!store.ok) throw Error(store.reason);
  const jobs = !resume && host.observe ? await host.observe([id]) : host.agents();
  if (!jobs.ok) throw Error(jobs.reason);
  const failed = jobs.value.find(job => job.id === id && job.identityUnverified);
  if (failed) throw Error("Worker held · " + (failed.waitingFor ?? "identity unavailable"));
  const current = () => {
    const saved = store.value.read();
    const run = saved && parseRunFile(saved);
    if (!run || run.overseer !== crewId(host.own) || run.spec !== spec || (resume && run.state !== "running"))
      throw Error("Check the current overseer and run before messaging");
    const row = pendingLaunches(store.value, saved, deps, run, jobs.value, deps.now().toISOString())?.verified.get(id);
    if (row?.state !== "owned" || row.handle.session.source.runtime !== "codex")
      throw Error("No matching Codex worker in this run");
    return row;
  };
  const row = current();
  const r = row.handle.reservation;
  const sitter = r.target.kind === "babysit";
  const git = gitAt(r.cwd, deps.runner);
  const startup = resume && !sitter && startupReceipt(r);
  let startupHead: string | undefined;
  if (startup) {
    const head = git.out(["rev-parse", "HEAD"]);
    if (!head.ok || !await host.confirm(row.handle)) throw Error("Cannot verify the stopped worker and checkout");
    startupHead = head.value;
    const room = await observeRoom(cwd, spec, parseRunFile(store.value.read() ?? ""), deps);
    if (!room.slots || !machineFree(room.machineBusy)) throw Error("No capacity to resume this worker");
  }
  const check = () => {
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
  if (resume && !sitter && !startup) {
    const head = git.out(["rev-parse", "HEAD"]);
    if (!head.ok || !recoverableClaim(git, row, head.value)) throw Error("Cannot resume without the original worker claim");
  }
  const message = startup
    ? "Continue startup in your assigned checkout using the original skill, request and revision. Preserve the existing merge. Refresh context, resolve the failed checks and take the normal phase claim before implementation. Stop on competing ownership.\n" + text
    : resume && sitter ? babysitterContinuation(row.handle, root, host.revision) + "\n" + text : text;
  return deliverWorkerMessage(workerRpc(rpc), row.handle, message, resume, check, resume && sitter ? root : undefined);
}

export async function deliverWorkerMessage(rpc: ProbeRpc, handle: WorkerHandle, text: string, resume: boolean, check: () => void, root?: string) {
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
  if (!isDeepStrictEqual(turns, await assignmentTurns(rpc, handle))) throw Error("Worker turn changed before delivery");
  check();
  const input = [{ type: "text", text: "Your crew overseer sent this message within the existing assignment and approvals.\n" + text },
    ...(root ? [{ type: "skill", name: "spec", path: join(root, "skills/spec/SKILL.md") }] : [])];
  const sent = resume ? await rpc.request("turn/start", { threadId, input })
    : await rpc.request("turn/steer", { threadId, input, expectedTurnId: latest.id });
  const ack = sent.ok && isRecord(sent.value) && sent.value;
  const turn = ack && (resume ? isRecord(ack.turn) && ack.turn.id : ack.turnId);
  if (!workerToken(turn) || (resume ? turns.some(t => t.id === turn) : turn !== latest.id))
    throw Error("Delivery unconfirmed. Check the same thread before any retry." + (sent.ok ? "" : " " + sent.reason));
  return "Accepted by " + crewId(handle.session) + " · " + (resume ? "resumed" : "steered") + " turn " + turn;
}
