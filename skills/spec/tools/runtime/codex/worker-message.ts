import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import { gitAt } from "../../core/git";
import { recoverableClaim } from "../../crew/claim-recovery";
import { runFileStore, systemCrewDeps } from "../../crew/deps";
import { pendingLaunches } from "../../crew/ordinary-picks";
import { parseRunFile } from "../../crew/run-state";
import { sameWorker, type WorkerHandle } from "../../crew/worker-ownership";
import { crewId, type CrewHost } from "../crew-host";
import { assignmentTurns } from "./ordinary-history";
import type { ProbeRpc } from "./probe-rpc";
import { assignedThread } from "./worker-handoff";
import { workerToken } from "./worker-pages";

export async function messageWorker(rpc: ProbeRpc, cwd: string, spec: string | undefined, args: string[], host: CrewHost) {
  const [id, text, option] = args;
  const resume = option === "--resume";
  if (!id || !text?.trim() || args.length !== (resume ? 3 : 2)) throw Error("crew message <job-id> <text> [--resume]");
  const deps = systemCrewDeps();
  const store = runFileStore(cwd, deps.runner, spec);
  if (!store.ok) throw Error(store.reason);
  const jobs = host.agents();
  if (!jobs.ok) throw Error(jobs.reason);
  const current = () => {
    const saved = store.value.read();
    const run = saved && parseRunFile(saved);
    if (!run || run.overseer !== crewId(host.own) || run.spec !== spec || (resume && run.state !== "running"))
      throw Error("Check the current overseer and run before messaging");
    const row = pendingLaunches(store.value, saved, deps, run, jobs.value, deps.now().toISOString())?.verified.get(id);
    if (row?.state !== "owned" || row.handle.session.source.runtime !== "codex" || row.handle.reservation.target.kind !== "execute")
      throw Error("No matching execution worker in this run");
    return row;
  };
  const row = current();
  const check = () => {
    if (!sameWorker(current().handle, row.handle)) throw Error("Worker assignment changed before delivery");
  };
  if (resume) {
    const git = gitAt(row.handle.reservation.cwd, deps.runner);
    const head = git.out(["rev-parse", "HEAD"]);
    if (!head.ok || !recoverableClaim(git, row, head.value)) throw Error("Cannot resume without the original worker claim");
  }
  return deliverWorkerMessage(rpc, row.handle, text, resume, check);
}

export async function deliverWorkerMessage(rpc: ProbeRpc, handle: WorkerHandle, text: string, resume: boolean, check: () => void) {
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
  const input = [{ type: "text", text: "Your crew overseer sent this message within the existing assignment and approvals.\n" + text }];
  const sent = resume ? await rpc.request("turn/start", { threadId, input })
    : await rpc.request("turn/steer", { threadId, input, expectedTurnId: latest.id });
  const ack = sent.ok && isRecord(sent.value) && sent.value;
  const turn = ack && (resume ? isRecord(ack.turn) && ack.turn.id : ack.turnId);
  if (!workerToken(turn) || (resume ? turns.some(t => t.id === turn) : turn !== latest.id))
    throw Error("Delivery unconfirmed. Check the same thread before any retry." + (sent.ok ? "" : " " + sent.reason));
  return "Accepted by " + crewId(handle.session) + " · " + (resume ? "resumed" : "steered") + " turn " + turn;
}
