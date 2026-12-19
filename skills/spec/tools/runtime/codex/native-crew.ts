import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { launchTitle } from "../../launch/title";
import type { Agent } from "../../sessions/agents";
import type { LiveSession } from "../../sessions/live";
import { crewId, type CrewHost } from "../crew-host";
import { sameSession, sameSource } from "../identity";
import { LOCAL_CODEX, type RuntimeSession, type SessionRef } from "../sessions";
import { codexSession, nativeRoot } from "./decode";
import { codexHistory } from "./controller-history";
import { callingDesktop } from "./desktop-caller";
import type { ProbeRpc } from "./probe-rpc";
import { scanLoaded } from "./scan";
import type { WorkerHistory } from "./worker-activity";
import { sameWorker, type WorkerHandle } from "../../crew/worker-ownership";
import { bootstrapStop, missingRoot } from "./bootstrap-stop";
import { checkAssignment } from "./ordinary-history";
import { verifyShutdown } from "./worker-shutdown";
import { turnItems } from "./worker-observe";
import { assignmentDigest, recoverTask, checkEmptyRoot, createWorkerRoot, launchWindow, nameWorker, sendWorkerTask, type WorkerInput, type WorkerStartRpc } from "./worker-start-native";

interface Context {
  own: SessionRef;
  cwd: string;
  root: string;
  revision: string;
  controller?: boolean;
  rpc: ProbeRpc;
  workers(): WorkerHandle[];
}

export function liveSession(session: RuntimeSession): LiveSession {
  const problem = session.parent || session.nonRoot ? "not a root thread" : session.attention === "error" ? "thread error" : undefined;
  return { ...(problem && { controllerProblem: problem }), sessionId: crewId(session.ref), cwd: session.cwd, name: session.name,
    status: session.status, updatedAt: new Date(session.changedAt), updatedFrom: session.changedFrom };
}

function reader(rpc: ProbeRpc) {
  type Request = Parameters<WorkerHistory>[0] | Parameters<WorkerStartRpc["request"]>[0];
  return ({ method, ...params }: Request, signal: AbortSignal) => {
    signal.throwIfAborted();
    return rpc.request(method, params);
  };
}

// A daemon can unload an idle thread. Only a matching terminal turn and its
// history establish completion, never the absence of a live process.
async function workerStatus(rpc: ProbeRpc, handle: WorkerHandle) {
  const { session, turn, reservation: { target, cwd } } = handle;
  const { id: threadId } = session;
  const name = launchTitle(target.spec, target.kind, target.id);
  const agent: Agent = { name, cwd, id: crewId(session), kind: "background", sessionId: threadId, state: "working" };
  const read = await rpc.request("thread/read", { threadId, includeTurns: false });
  if (!read.ok) throw Error("worker thread unavailable");
  const thread = isRecord(read.value) && read.value.thread;
  if (!isRecord(thread) || !nativeRoot(thread) || thread.id !== threadId || thread.name !== name || thread.cwd !== cwd
    || !isRecord(thread.status)) throw Error("Crew worker identity changed. Preserve its reservation.");
  const list = await rpc.request("thread/turns/list", { threadId, limit: 2, sortDirection: "desc" });
  if (!list.ok) throw Error("worker turn unavailable");
  const page = list.value;
  if (!isRecord(page) || page.nextCursor !== null || !Array.isArray(page.data) || page.data.length !== 1
    || !isRecord(page.data[0]) || page.data[0].id !== turn) throw Error("Worker turn changed. Preserve the original assignment.");
  const state = page.data[0].status;
  if (state === "inProgress" && thread.status.type === "active") {
    const flags = thread.status.activeFlags;
    if (Array.isArray(flags) && flags.length) {
      agent.state = "blocked";
      agent.waitingFor = flags.join(", ");
    }
    return { agent, unloaded: false };
  }
  const failed = state === "failed" || state === "interrupted";
  if ((!failed && (state !== "completed" || page.data[0].error != null)) || !["idle", "notLoaded"].includes(String(thread.status.type))) {
    agent.state = "blocked";
    agent.waitingFor = "verify the original worker turn";
    return { agent, unloaded: false };
  }
  agent.state = failed ? "failed" : "done";
  return { agent, terminal: state, unloaded: thread.status.type === "notLoaded" };
}

async function inspect(rpc: ProbeRpc, handle: WorkerHandle) {
  const { agent, unloaded, terminal } = await workerStatus(rpc, handle);
  if (!terminal) return { agent };
  const { session: { id: threadId }, turn } = handle;
  const signal = AbortSignal.timeout(15000);
  const reads = { handle, read: reader(rpc) };
  const items = await turnItems({ handle, reads, signal }, content => checkAssignment(content, handle));
  await verifyShutdown({ handle, read: reads.read, signal }, items.actions, unloaded);
  const fresh = await rpc.request("thread/turns/list", { threadId, limit: 2, sortDirection: "desc" });
  if (!fresh.ok || !isRecord(fresh.value) || fresh.value.nextCursor !== null || !Array.isArray(fresh.value.data)
    || fresh.value.data.length !== 1 || fresh.value.data[0]?.id !== turn || fresh.value.data[0]?.status !== terminal
    || (terminal === "completed" && fresh.value.data[0]?.error != null)) throw Error("original turn no longer confirmed");
  if (handle.reservation.target.kind === "babysit" && (terminal !== "completed" || !items.final || !items.finalLatest))
    return { agent: unverified(handle, Error("worker stopped without a verified final report")), handle };
  if (terminal === "completed") agent.bootstrapStop = bootstrapStop(handle, items.inputs, items.actions);
  return { agent, text: items.text, handle, terminal };
}

function unverified(handle: WorkerHandle, error: unknown): Agent {
  const { target, cwd } = handle.reservation;
  return { id: crewId(handle.session), cwd, sessionId: handle.session.id, kind: "background",
    name: launchTitle(target.spec, target.kind, target.id), state: "blocked", identityUnverified: true,
    waitingFor: error instanceof Error ? error.message : "worker observation failed" };
}

export async function stoppedWorkers(rpc: ProbeRpc, handles: WorkerHandle[]) {
  const ended: WorkerHandle[] = [];
  for (const handle of handles) {
    if (!sameSource(handle.session.source, LOCAL_CODEX)) continue;
    try {
      const result = await inspect(rpc, handle);
      if (result.handle) ended.push(handle);
    } catch {
      // Incomplete evidence leaves just this attempt charged.
    }
  }
  return ended;
}

type Scope = "caller" | "sessions" | "wait" | "full";

async function liveInventory({ rpc, own, cwd, controller }: Context, scope: Scope) {
  const now = new Date().toISOString();
  if (scope === "caller") {
    const read = await rpc.request("thread/read", { threadId: own.id, includeTurns: false });
    if (!read.ok) throw Error(read.reason);
    const caller = codexSession(read.value, own.id, LOCAL_CODEX, now);
    if (!caller.ok) throw Error(caller.reason);
    return { me: caller.value, sessions: [liveSession(caller.value)] };
  }
  const scan = await scanLoaded(rpc, LOCAL_CODEX, now);
  if (scan.reason) throw Error(scan.reason);
  const sessions = scan.snapshot.sessions.map(liveSession);
  let me = scan.snapshot.sessions.find(s => sameSession(s.ref, own));
  if (!me && controller) {
    me = await callingDesktop(rpc, own.id, cwd, now);
    if (me) sessions.push(liveSession(me));
  }
  if (!me) throw Error("The daemon cannot see this Codex session and no live Desktop controller matched this checkout");
  return { me, sessions };
}

export function nativeCrew(context: Context): CrewHost & { refresh(scope: Scope): Promise<void> } {
  const { rpc, own, root, cwd } = context;
  const readerForStart = reader(rpc);
  const sessions: LiveSession[] = [];
  const rows = new Map<string, { agent: Agent; text?: string; handle?: WorkerHandle; terminal?: string }>();
  const workers = () => context.workers().filter(handle => sameSource(handle.session.source, LOCAL_CODEX));
  let complete = false;
  const pinned = new Map<string, WorkerHandle>();
  return {
    own, sessions, revision: context.revision,
    stopped: handles => stoppedWorkers(rpc, handles),
    history: (owner, root) => codexHistory(rpc, owner, root),
    lastTurn: id => rows.get(id)?.text,
    agents: () => complete ? { ok: true, value: Array.from(rows.values(), row => row.agent) }
      : { ok: false, reason: "Full crew inventory required" },
    async refresh(scope: Scope = "full") {
      complete = false;
      const { me, sessions: current } = await liveInventory(context, scope);
      if (me.parent || (context.controller && me.nonRoot) || me.cwd !== cwd || me.status !== "busy" || me.attention === "error" || !sameSession(me.ref, own))
        throw Error("Crew requires the active root Codex session in this checkout");
      sessions.splice(0, sessions.length, ...current);
      rows.clear();
      pinned.clear();
      if (scope === "sessions" || scope === "caller") return;
      for (const handle of workers()) {
        if (sameSession(own, handle.session)) continue;
        const id = crewId(handle.session);
        pinned.set(id, handle);
        if (scope === "wait") continue;
        try { rows.set(id, await inspect(rpc, handle)); }
        catch (error) {
          rows.set(id, { agent: unverified(handle, error) });
        }
      }
      complete = scope === "full";
    },
    async observe(ids) {
      const agents: Agent[] = [];
      for (const id of ids) {
        const handle = pinned.get(id);
        if (!handle) continue;
        try {
          agents.push((await workerStatus(rpc, handle)).agent);
        } catch (error) {
          agents.push(unverified(handle, error));
        }
      }
      return { ok: true, value: agents };
    },
    async stoppedBootstrap(r) {
      try {
        const handle = await missingRoot(rpc, r);
        if (!handle || sameSession(own, handle.session) || workers().some(w => sameSession(w.session, handle.session))) return;
        if ((await inspect(rpc, handle)).agent.bootstrapStop) return handle;
      } catch { return; }
    },
    async recoverTurn(session, cwd, title, digest) {
      if (!sameSource(session.source, LOCAL_CODEX) || sameSession(own, session)) return;
      const window = launchWindow({ source: LOCAL_CODEX, request: readerForStart }, LOCAL_CODEX, cwd, false);
      try { return await recoverTask(window.native, session.id, title, digest); }
      catch { return; }
      finally { window.close(); }
    },
    async launch(input) {
      const window = launchWindow({ source: LOCAL_CODEX, request: (request, signal) => {
        const issue = () => readerForStart(request, signal);
        return input.send && (request.method === "thread/name/set" || request.method === "turn/start")
          ? input.send(issue) : issue();
      } }, LOCAL_CODEX, input.cwd, true);
      try {
        const native = window.native;
        const session = await createWorkerRoot(native, sessions.map(s => s.sessionId.replace(/^codex-/, "")));
        const id = session.id;
        const skill = join(root, "skills/spec/SKILL.md");
        const assignment: WorkerInput = [{ type: "text", text: [
          "Assigned crew member. Use the ordinary crew section in native-entry.md.",
          "Request: " + input.args.join(" "), "Expected package revision: " + context.revision, input.brief,
          "Assigned skill: " + skill,
          "Open this exact file first, even if discovery lists a newer alias. Use its sibling native-entry.md and its tools/codex.ts.",
          "Keep the Expected package revision. If the assigned package is missing or mismatched, stop and preserve the assignment.",
        ].join("\n") }, { type: "skill", name: "spec", path: skill }];
        if (input.saveRoot && !await input.saveRoot(session, assignmentDigest(assignment))) throw Error("root changed");
        await checkEmptyRoot(native, id);
        await nameWorker(native, id, input.title);
        await checkEmptyRoot(native, id, input.title);
        const turn = await sendWorkerTask(native, id, input.title, assignment).catch(error => {
          if (!input.saveRoot || native.stage !== "turn/start and acknowledgement") throw error;
          return recoverTask(native, id, input.title, assignmentDigest(assignment));
        });
        rows.set(crewId(session), { agent: { id: crewId(session), name: input.title, cwd: input.cwd,
          sessionId: id, kind: "background", state: "working" } });
        return { ok: true, value: { id: crewId(session), name: input.title, thread: id, turn } };
      } catch {
        return { ok: false, reason: window.held().reason };
      } finally { window.close(); }
    },
    async confirm(handle) {
      const id = crewId(handle.session);
      const prior = rows.get(id);
      if (!prior?.handle || !sameWorker(prior.handle, handle) || sameSession(own, handle.session)) return false;
      try {
        const final = await inspect(rpc, handle);
        return !!final.terminal && final.terminal === prior.terminal && final.agent.bootstrapStop === prior.agent.bootstrapStop
          && (handle.reservation.target.kind === "execute" || final.text === prior.text)
          && workers().some(h => sameWorker(handle, h));
      } catch { return false; }
    },
  };
}
