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
import { descendants, workerSources, type WorkerHistory } from "./worker-activity";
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

function emptyPage(value: unknown) {
  return isRecord(value) && value.nextCursor === null && Array.isArray(value.data) && value.data.length === 0;
}

async function isArchived(rpc: ProbeRpc, handle: WorkerHandle) {
  const threadId = handle.session.id;
  const result = await rpc.request("thread/list", { includedThreadIds: [threadId], archived: true,
    sourceKinds: workerSources, modelProviders: [], limit: 2 });
  const list = result.ok && result.value;
  if (emptyPage(list)) return false;
  if (!isRecord(list) || list.nextCursor !== null || !Array.isArray(list.data) || list.data.length !== 1
    || !isRecord(list.data[0]) || list.data[0].id !== threadId || list.data[0].cwd !== handle.reservation.cwd)
    throw Error("Cannot verify worker archive");
  return true;
}

async function settled(rpc: ProbeRpc, threadId: string) {
  const terminals = await rpc.request("thread/backgroundTerminals/list", { threadId, limit: 1 });
  if (!terminals.ok || !emptyPage(terminals.value)) return false;
  const children = await descendants(reader(rpc), threadId, AbortSignal.timeout(10000));
  for (const child of children.values()) {
    if (!isRecord(child.status) || !["idle", "notLoaded"].includes(String(child.status.type))) return false;
    const jobs = await rpc.request("thread/backgroundTerminals/list", { threadId: child.id, limit: 1 });
    if (!jobs.ok || !emptyPage(jobs.value)) return false;
  }
  return true;
}

// A daemon can unload an idle thread. Only a matching terminal turn and its
// history establish completion, never the absence of a live process.
async function inspect(rpc: ProbeRpc, handle: WorkerHandle) {
  const { session, turn, reservation: { target, cwd } } = handle;
  const { id: threadId } = session;
  const name = launchTitle(target.spec, target.kind, target.id);
  const agent: Agent = { name, cwd, id: crewId(session), kind: "background", sessionId: threadId, state: "working" };
  const read = await rpc.request("thread/read", { threadId, includeTurns: false });
  const thread = read.ok && isRecord(read.value) && read.value.thread;
  if (!isRecord(thread) || !nativeRoot(thread) || thread.id !== threadId || thread.name !== name || thread.cwd !== cwd
    || !isRecord(thread.status)) throw Error("Crew worker identity changed. Preserve its reservation.");
  const list = await rpc.request("thread/turns/list", { threadId, limit: 2, sortDirection: "desc" });
  const page = list.ok && list.value;
  if (!isRecord(page) || page.nextCursor !== null || !Array.isArray(page.data) || page.data.length !== 1
    || !isRecord(page.data[0]) || page.data[0].id !== turn) throw Error("Worker turn changed. Preserve the original assignment.");
  const state = page.data[0].status;
  if (state === "inProgress" && thread.status.type === "active") {
    const flags = thread.status.activeFlags;
    if (Array.isArray(flags) && flags.length) {
      agent.state = "blocked";
      agent.waitingFor = flags.join(", ");
    }
    return { agent };
  }
  if (state !== "completed" || page.data[0].error != null || !["idle", "notLoaded"].includes(String(thread.status.type))) {
    agent.state = "blocked";
    agent.waitingFor = "verify the original worker turn";
    return { agent };
  }
  const items = await turnItems({ handle, reads: { handle, read: reader(rpc) }, signal: AbortSignal.timeout(15000) });
  const archived = thread.status.type === "notLoaded" && await isArchived(rpc, handle);
  if (items.final && (archived || await settled(rpc, threadId))) {
    agent.state = "done";
    return { agent, text: items.final };
  }
  agent.state = "blocked";
  agent.waitingFor = "worker completion and terminal cleanup";
  return { agent };
}

export function nativeCrew(context: Context): CrewHost {
  const { rpc, own, root, cwd } = context;
  const sessions: LiveSession[] = [];
  const rows = new Map<string, { agent: Agent; text?: string }>();
  const workers = () => context.workers().filter(handle => sameSource(handle.session.source, LOCAL_CODEX));
  return {
    own, sessions, revision: context.revision,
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
      for (const handle of workers()) {
        if (sameSession(own, handle.session)) continue;
        const id = crewId(handle.session);
        try { rows.set(id, await inspect(rpc, handle)); }
        catch {
          const { target, cwd } = handle.reservation;
          rows.set(id, { agent: { id, cwd, sessionId: handle.session.id, kind: "background",
            name: launchTitle(target.spec, target.kind, target.id), state: "blocked", identityUnverified: true, waitingFor: "verify worker identity and turn" } });
        }
      }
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
    async archive(id) {
      try {
        const handle = workers().find(h => crewId(h.session) === id);
        if (!handle || sameSession(own, handle.session) || !rows.get(id)?.text) return false;
        const final = await inspect(rpc, handle);
        if (!final.text || rows.get(id)?.text !== final.text) return false;
        const threadId = handle.session.id;
        if (!await isArchived(rpc, handle)) {
          const ack = await rpc.request("thread/archive", { threadId });
          if (!ack.ok || !await isArchived(rpc, handle)) return false;
        }
        const remaining = await rpc.request("thread/list", { ancestorThreadId: threadId,
          archived: false, sourceKinds: workerSources, modelProviders: [], limit: 1 });
        if (!remaining.ok || !emptyPage(remaining.value)) return false;
        rows.delete(id);
        return true;
      } catch { return false; }
    },
  };

  function readerForStart({ method, ...params }: Parameters<import("./worker-start-native").WorkerStartRpc["request"]>[0], signal: AbortSignal) {
    signal.throwIfAborted();
    return rpc.request(method, params);
  }
}
