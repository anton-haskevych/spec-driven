import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { launchTitle } from "../../launch/title";
import type { Agent } from "../../sessions/agents";
import type { LiveSession } from "../../sessions/live";
import { crewId, type CrewHost } from "../crew-host";
import { sameSession, sameSource } from "../identity";
import { LOCAL_CODEX, type RuntimeSession, type SessionRef } from "../sessions";
import { loadedSession, nativeRoot, PAGE_SIZE } from "./decode";
import { codexHistory } from "./controller-history";
import { callingDesktop } from "./desktop-caller";
import type { ProbeRpc } from "./probe-rpc";
import { readSession, scanLoaded } from "./scan";
import { workerSources, type WorkerHistory } from "./worker-activity";
import { scanWorkerPages } from "./worker-pages";
import { sameWorker, type WorkerHandle } from "../../crew/worker-ownership";
import { bootstrapStop, missingRoot } from "./bootstrap-stop";
import { beforePickup } from "../../crew/pickup-evidence";
import { checkAssignment, assignmentTurns } from "./ordinary-history";
import { isDeepStrictEqual } from "node:util";
import { verifyShutdown } from "./worker-shutdown";
import { turnItems } from "./worker-observe";
import { assignmentDigest, recoverTask, checkEmptyRoot, createWorkerRoot, launchWindow, nameWorker, sendWorkerTask, type WorkerInput, type WorkerStartRpc } from "./worker-start-native";

interface Context {
  own: SessionRef;
  cwd: string;
  root: string;
  revision: string;
  controller?: boolean;
  desktopWorker?: RuntimeSession;
  rpc: ProbeRpc;
  workers(): WorkerHandle[];
}

export function liveSession(session: RuntimeSession): LiveSession {
  const problem = session.parent || session.nonRoot ? "not a root thread" : session.attention === "error" ? "thread error" : undefined;
  return { ...(problem && { controllerProblem: problem }), sessionId: crewId(session.ref), cwd: session.cwd, name: session.name,
    status: session.status, updatedAt: new Date(session.changedAt), updatedFrom: session.changedFrom };
}

export function reader(rpc: ProbeRpc) {
  type Request = Parameters<WorkerHistory>[0] | Parameters<WorkerStartRpc["request"]>[0];
  return ({ method, ...params }: Request, signal: AbortSignal) => {
    signal.throwIfAborted();
    return rpc.request(method, params);
  };
}

// A daemon can unload an idle thread. Only a matching terminal turn and its
// history establish completion, never the absence of a live process.
async function workerStatus(rpc: ProbeRpc, handle: WorkerHandle) {
  const { session, reservation: { target, cwd } } = handle;
  const { id: threadId } = session;
  const name = launchTitle(target.spec, target.kind, target.id);
  const agent: Agent = { name, cwd, id: crewId(session), kind: "background", sessionId: threadId, state: "working" };
  const read = await rpc.request("thread/read", { threadId, includeTurns: false });
  if (!read.ok) throw Error("worker thread unavailable");
  const thread = isRecord(read.value) && read.value.thread;
  if (!isRecord(thread) || !nativeRoot(thread) || thread.id !== threadId || thread.name !== name || thread.cwd !== cwd
    || !isRecord(thread.status)) throw Error("Crew worker identity changed. Preserve its reservation.");
  const turns = await assignmentTurns(rpc, handle);
  const state = turns[0]!.status;
  if (thread.status.type === "notLoaded" && turns[0]!.unfinished)
    throw Error("Worker may still be active in another Codex client. Verify its turn there.");
  if (state === "inProgress" && thread.status.type === "active") {
    const flags = thread.status.activeFlags;
    if (Array.isArray(flags) && flags.length) {
      agent.state = "blocked";
      agent.waitingFor = flags.join(", ");
    }
    return { agent, unloaded: false };
  }
  const failed = state === "failed" || state === "interrupted";
  if ((!failed && state !== "completed") || !["idle", "notLoaded"].includes(String(thread.status.type))) {
    agent.state = "blocked";
    agent.waitingFor = "verify the original worker turn";
    return { agent, unloaded: false };
  }
  agent.state = failed ? "failed" : "done";
  return { agent, terminal: state, turns, unloaded: thread.status.type === "notLoaded" };
}

async function inspect(rpc: ProbeRpc, handle: WorkerHandle) {
  const { agent, unloaded, terminal, turns } = await workerStatus(rpc, handle);
  if (!terminal || !turns) return { agent };
  const signal = AbortSignal.timeout(15000);
  const read = reader(rpc);
  const actions: Record<string, unknown>[] = [];
  let items: Awaited<ReturnType<typeof turnItems>> | undefined;
  for (const { id } of turns) {
    const current = { ...handle, turn: id };
    const history = await turnItems({ handle: current, reads: { handle: current, read }, signal },
      id === handle.turn ? content => checkAssignment(content, handle) : "continuation");
    items ??= history;
    actions.push(...history.actions);
  }
  if (!items) throw Error("worker history missing");
  await verifyShutdown({ handle: { ...handle, turn: turns[0]!.id }, read, signal }, actions, unloaded);
  if (!isDeepStrictEqual(turns, await assignmentTurns(rpc, handle))) throw Error("worker changed during shutdown");
  if (handle.reservation.target.kind === "babysit" && (terminal !== "completed" || !items.finalLatest || !items.text?.trim()))
    return { agent: unverified(handle, Error("worker stopped without a verified final report")), handle };
  if (turns.length === 1) agent.bootstrapStop = bootstrapStop(handle, items.inputs, actions);
  if ((turns.length > 1 || items.inputs > 1) && beforePickup(handle.reservation)) agent.startupFollowUp = true;
  return { agent, text: items.text, handle, terminal: turns[0]!.id + ":" + terminal };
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

type Scope = "caller" | "checkout" | "sessions" | "wait" | "roster" | "full";

async function checkoutPeers({ rpc, own, cwd }: Context, now: string) {
  const peers: LiveSession[] = [];
  try {
    const ids = await scanWorkerPages(async cursor => {
      const reply = await rpc.request("thread/list", { cwd, archived: false, sourceKinds: workerSources,
        modelProviders: [], cursor, limit: PAGE_SIZE });
      if (reply.ok) return reply.value;
    }, PAGE_SIZE, thread => {
      if (typeof thread.id !== "string" || thread.cwd !== cwd) return;
      const session = loadedSession({ thread }, thread.id, LOCAL_CODEX, now);
      if (!session.ok) return;
      if (thread.id === own.id) {
        if (session.value?.status !== "busy" || session.value.attention === "error") return;
      } else if (session.value) peers.push(liveSession(session.value));
      return thread.id;
    });
    if (ids.has(own.id)) return peers;
  } catch { return; }
}

async function liveInventory(context: Context, scope: Scope) {
  const { rpc, own, cwd, controller, desktopWorker } = context;
  const now = new Date().toISOString();
  const all = scope === "full" || scope === "sessions";
  const sessions: LiveSession[] = [];
  let me: RuntimeSession | undefined;
  if (all) {
    const scan = await scanLoaded(rpc, LOCAL_CODEX, now);
    if (scan.reason) throw Error(scan.reason);
    sessions.push(...scan.snapshot.sessions.map(liveSession));
    me = scan.snapshot.sessions.find(s => sameSession(s.ref, own));
  } else {
    const read = await readSession(rpc, LOCAL_CODEX, own.id, now);
    if (!read.ok) throw Error(read.reason);
    me = read.value;
    if (me) sessions.push(liveSession(me));
  }
  if (desktopWorker) {
    if (me) throw Error("Worker moved between Codex servers. Check its current turn.");
    me = desktopWorker;
    sessions.push(liveSession(me));
  }
  if (!me && controller) {
    me = await callingDesktop(rpc, own.id, cwd, now);
    if (me) sessions.push(liveSession(me));
  }
  if (!me) throw Error("The daemon cannot see this Codex session and no live Desktop controller matched this checkout");
  const peers = scope === "checkout" && !desktopWorker ? await checkoutPeers(context, now) : undefined;
  if (peers) sessions.push(...peers);
  return { me, sessions, all, peers };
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
      const { me, sessions: current, all, peers } = await liveInventory(context, scope);
      if (me.parent || (context.controller && me.nonRoot) || me.cwd !== cwd || me.status !== "busy" || me.attention === "error" || !sameSession(me.ref, own))
        throw Error("Crew requires the active root Codex session in this checkout");
      sessions.splice(0, sessions.length, ...current);
      this.sessionScope = all ? undefined : peers ? "checkout" : "caller";
      rows.clear();
      pinned.clear();
      if (scope === "sessions" || scope === "caller" || scope === "checkout") return;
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
      complete = scope === "full" || scope === "roster";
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
        native.stage = "saving the worker before dispatch";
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
