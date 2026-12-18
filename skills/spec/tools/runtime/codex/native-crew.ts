import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import type { WorkerHandle } from "../../crew/worker-ownership";
import { LOCAL_CODEX } from "../sessions";
import { launchTitle } from "../../launch/title";
import type { Agent } from "../../sessions/agents";
import type { LiveSession } from "../../sessions/live";
import { crewId, type CrewHost } from "../crew-host";
import { sameSession, sameSource } from "../identity";
import type { RuntimeSession, SessionRef } from "../sessions";
import { nativeRoot } from "./decode";
import { callingDesktop } from "./desktop-caller";
import type { ProbeRpc } from "./probe-rpc";
import { scanLoaded } from "./scan";
import type { WorkerHistory } from "./worker-activity";
import { sameWorker } from "../../crew/worker-ownership";
import { checkAssignment, preClaimRefusal } from "./ordinary-history";
import { verifyShutdown } from "./worker-shutdown";
import { turnItems } from "./worker-observe";
import { checkEmptyRoot, createWorkerRoot, launchWindow, nameWorker, sendWorkerTask, type WorkerInput } from "./worker-start-native";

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
  return { sessionId: crewId(session.ref), cwd: session.cwd, name: session.name,
    status: session.status, updatedAt: new Date(session.changedAt), updatedFrom: session.changedFrom };
}

function reader(rpc: ProbeRpc): WorkerHistory {
  return ({ method, ...params }, signal) => {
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
  if (terminal !== "completed" || !items.final || !items.finalLatest)
    return { agent: unverified(handle, Error("worker stopped without a verified final report")), handle };
  if (preClaimRefusal(handle, items.actions)) agent.preClaimRefusal = true;
  return { agent, text: items.final, handle };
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

export function nativeCrew(context: Context): CrewHost {
  const { rpc, own, root, cwd } = context;
  const sessions: LiveSession[] = [];
  const rows = new Map<string, { agent: Agent; text?: string; handle?: WorkerHandle }>();
  const workers = () => context.workers().filter(handle => sameSource(handle.session.source, LOCAL_CODEX));
  const pinned = new Map<string, WorkerHandle>();
  return {
    own, sessions, revision: context.revision,
    stopped: handles => stoppedWorkers(rpc, handles),
    lastTurn: id => rows.get(id)?.text,
    agents: () => ({ ok: true, value: Array.from(rows.values(), row => row.agent) }),
    async refresh() {
      const scan = await scanLoaded(rpc, LOCAL_CODEX, new Date().toISOString());
      if (scan.reason) throw Error(scan.reason);
      const loaded = scan.snapshot.sessions.find(s => sameSession(s.ref, own));
      const me = loaded ?? (context.controller && await callingDesktop(rpc, own.id, cwd, new Date().toISOString()));
      if (!me) throw Error("The daemon cannot see this Codex session and no live Desktop controller matched this checkout");
      if (me.parent || me.cwd !== cwd || me.status !== "busy" || me.attention === "error" || !sameSession(me.ref, own))
        throw Error("Crew requires the active root Codex session in this checkout");
      sessions.splice(0, sessions.length, ...scan.snapshot.sessions.map(liveSession));
      if (!loaded) sessions.push(liveSession(me));
      rows.clear();
      pinned.clear();
      for (const handle of workers()) {
        if (sameSession(own, handle.session)) continue;
        const id = crewId(handle.session);
        pinned.set(id, handle);
        try { rows.set(id, await inspect(rpc, handle)); }
        catch (error) {
          rows.set(id, { agent: unverified(handle, error) });
        }
      }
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
    async launch(input) {
      const window = launchWindow({ source: LOCAL_CODEX, request: readerForStart }, LOCAL_CODEX, input.cwd, true);
      try {
        const native = window.native;
        const session = await createWorkerRoot(native, sessions.map(s => s.sessionId.replace(/^codex-/, "")));
        const id = session.id;
        await checkEmptyRoot(native, id);
        await nameWorker(native, id, input.title);
        await checkEmptyRoot(native, id, input.title);
        const skill = join(root, "skills/spec/SKILL.md");
        const assignment: WorkerInput = [{ type: "text", text: [
          "Assigned crew member. Use the ordinary crew section in native-entry.md.",
          "Request: " + input.args.join(" "), "Expected package revision: " + context.revision, input.brief,
        ].join("\n") }, { type: "skill", name: "spec", path: skill }];
        const turn = await sendWorkerTask(native, id, input.title, assignment);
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
        return !!final.text && final.text === prior.text && final.agent.preClaimRefusal === prior.agent.preClaimRefusal
          && workers().some(h => sameWorker(handle, h));
      } catch { return false; }
    },
  };

  function readerForStart({ method, ...params }: Parameters<import("./worker-start-native").WorkerStartRpc["request"]>[0], signal: AbortSignal) {
    signal.throwIfAborted();
    return rpc.request(method, params);
  }
}
