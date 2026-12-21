import { observeWorkers, workerSignals } from "./worker-signals";
import { workerRpc } from "./worker-rpc";
import { join } from "node:path";
import type { Agent } from "../../sessions/agents";
import type { LiveSession } from "../../sessions/live";
import { crewId, type CrewHost } from "../crew-host";
import { sameSession, sameSource } from "../identity";
import { LOCAL_CODEX, type RuntimeSession, type SessionRef } from "../sessions";
import { loadedSession, PAGE_SIZE } from "./decode";
import { codexHistory } from "./controller-history";
import { callingDesktop } from "./desktop-caller";
import type { ProbeRpc } from "./probe-rpc";
import { readSession, scanLoaded } from "./scan";
import { workerSources } from "./worker-activity";
import { scanWorkerPages } from "./worker-pages";
import { sameWorker, type WorkerHandle } from "../../crew/worker-ownership";
import { missingRoot } from "./bootstrap-stop";
import { verifyUnsentRoot, assignmentDigest, recoverTask, checkEmptyRoot, createWorkerRoot, launchWindow, nameWorker, sendWorkerTask, type WorkerInput } from "./worker-start-native";
import { inspect, reader, stoppedWorkers, unverified, workerStatus } from "./worker-status";
export { reader, stoppedWorkers };

interface Context {
  own: SessionRef;
  cwd: string;
  root: string;
  revision: string;
  controller?: boolean;
  delegation?: import("../../crew/run-authority").Grant;
  desktopWorker?: RuntimeSession;
  rpc: ProbeRpc;
  workers(): WorkerHandle[];
}

export function liveSession(session: RuntimeSession): LiveSession {
  const problem = session.parent || session.nonRoot ? "not a root thread" : session.attention === "error" ? "thread error" : undefined;
  return { ...(problem && { controllerProblem: problem }), sessionId: crewId(session.ref), cwd: session.cwd, name: session.name,
    status: session.status, updatedAt: new Date(session.changedAt), updatedFrom: session.changedFrom };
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
    const scan = await scanLoaded(workerRpc(rpc, true), LOCAL_CODEX, now);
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

type NativeCrew = CrewHost & { refresh(scope: Scope): Promise<void>; recovery?: (handle: WorkerHandle) => boolean };

export function nativeCrew(context: Context): NativeCrew {
  const { own, root, cwd } = context;
  const rpc = workerRpc(context.rpc);
  const readerForStart = reader(context.rpc);
  const sessions: LiveSession[] = [];
  const rows = new Map<string, { agent: Agent; text?: string; handle?: WorkerHandle; terminal?: string }>();
  const workers = () => context.workers().filter(handle => sameSource(handle.session.source, LOCAL_CODEX));
  const current = (handle: WorkerHandle) => () => !!host.recovery?.(handle) && workers().some(row => sameWorker(handle, row));
  let complete = false;
  let signals: ReturnType<typeof workerSignals> | undefined;
  const pinned = new Map<string, WorkerHandle>();
  const host: NativeCrew = {
    own, sessions, revision: context.revision,
    stopped: handles => stoppedWorkers(rpc, handles),
    history: (owner, root) => codexHistory(rpc, owner, root),
    lastTurn: id => rows.get(id)?.text,
    agents: () => complete ? { ok: true, value: Array.from(rows.values(), row => row.agent) }
      : { ok: false, reason: "Full crew inventory required" },
    async refresh(scope: Scope = "full") {
      complete = false;
      if (context.delegation) {
        const scan = await scanLoaded(workerRpc(context.rpc, true), LOCAL_CODEX, new Date().toISOString());
        if (scan.reason || scope !== "full") throw Error("Cannot verify scheduled inventory");
        sessions.splice(0, sessions.length, ...scan.snapshot.sessions.map(liveSession));
      } else {
        const { me, sessions: live, all, peers } = await liveInventory(context, scope);
        if (me.parent || (context.controller && me.nonRoot) || me.cwd !== cwd || me.status !== "busy" || me.attention === "error" || !sameSession(me.ref, own))
          throw Error("Crew requires the active root Codex session in this checkout");
        sessions.splice(0, sessions.length, ...live);
        this.sessionScope = all ? undefined : peers ? "checkout" : "caller";
      }
      rows.clear();
      pinned.clear();
      if (scope === "sessions" || scope === "caller" || scope === "checkout") return;
      for (const handle of workers()) {
        if (!sameSession(own, handle.session)) pinned.set(crewId(handle.session), handle);
      }
      if (scope === "wait") return;
      const inspected = await Promise.all(Array.from(pinned, async ([id, handle]) => {
        try { return [id, await inspect(rpc, handle, current(handle))] as const; }
        catch (error) { return [id, { agent: unverified(handle, error) }] as const; }
      }));
      for (const [id, row] of inspected) rows.set(id, row);
      complete = scope === "full" || scope === "roster";
    },
    subscribe(ids, wake) {
      signals = workerSignals(ids, wake);
      return () => { signals?.close(); signals = undefined; };
    },
    async observeForWait(ids) {
      await signals?.ready;
      return observeWorkers(signals?.current() ?? rpc, ids, () => workers().filter(h => {
        const original = pinned.get(crewId(h.session));
        return original && sameWorker(original, h);
      }));
    },
    async observe(ids) {
      const agents = await Promise.all(ids.flatMap(id => {
        const handle = pinned.get(id);
        if (!handle) return [];
        return [workerStatus(rpc, handle, current(handle)).then(row => row.agent, error => unverified(handle, error))];
      }));
      return { ok: true, value: agents };
    },
    async stoppedBootstrap(r) {
      try {
        const handle = await missingRoot(rpc, r);
        if (!handle || sameSession(own, handle.session) || workers().some(w => sameSession(w.session, handle.session))) return;
        if ((await inspect(rpc, handle)).agent.bootstrapStop) return handle;
      } catch { return; }
    },
    async emptyRoot(session, cwd, title) {
      if (!sameSource(session.source, LOCAL_CODEX) || sameSession(own, session)) return false;
      const window = launchWindow({ source: LOCAL_CODEX, request: readerForStart }, LOCAL_CODEX, cwd, false);
      try { return await verifyUnsentRoot(window.native, session.id, title); }
      catch { return false; }
      finally { window.close(); }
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
          ? input.send(issue, request.method) : issue();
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
  return host;
}
