import { workerRpc } from "./worker-rpc";
import type { LiveSession } from "../../sessions/live";
import { type CallerContext } from "../caller-context";
import { crewId, sameSession } from "../identity";
import { LOCAL_CODEX, type RuntimeSession, type SessionRef } from "../sessions";
import { loadedSession, PAGE_SIZE } from "./decode";
import { codexHistory } from "./controller-history";
import { callingDesktop } from "./desktop-caller";
import type { ProbeRpc } from "./probe-rpc";
import { readSession, scanLoaded } from "./scan";
import { workerSources } from "./worker-activity";
import { scanWorkerPages } from "./worker-pages";

interface Context {
  own: SessionRef;
  cwd: string;
  revision: string;
  controller?: boolean;
  // Nobody's own turn: the coordinator acts for this overseer.
  scheduled?: true;
  desktopWorker?: RuntimeSession;
  rpc: ProbeRpc;
}

export function liveSession(session: RuntimeSession): LiveSession {
  const problem = session.parent || session.nonRoot ? "not a root thread" : session.attention === "error" ? "thread error" : undefined;
  return { ...(problem && { controllerProblem: problem }), sessionId: crewId(session.ref), cwd: session.cwd, name: session.name,
    status: session.status, updatedAt: new Date(session.changedAt), updatedFrom: session.changedFrom };
}

type Scope = "caller" | "checkout" | "sessions";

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
  const all = scope === "sessions";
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

type CrewCaller = CallerContext & { refresh(scope?: Scope): Promise<void> };

export function crewCaller(context: Context): CrewCaller {
  const { own, cwd } = context;
  const rpc = workerRpc(context.rpc);
  const sessions: LiveSession[] = [];
  return {
    crew: true, own, sessions, revision: context.revision,
    history: (owner, root) => codexHistory(rpc, owner, root),
    async refresh(scope: Scope = "sessions") {
      if (context.scheduled) {
        const scan = await scanLoaded(workerRpc(context.rpc, true), LOCAL_CODEX, new Date().toISOString());
        if (scan.reason) throw Error("Cannot verify scheduled inventory");
        sessions.splice(0, sessions.length, ...scan.snapshot.sessions.map(liveSession));
        return;
      }
      const { me, sessions: live, all, peers } = await liveInventory(context, scope);
      if (me.parent || (context.controller && me.nonRoot) || me.cwd !== cwd || me.status !== "busy" || me.attention === "error" || !sameSession(me.ref, own))
        throw Error("Crew requires the active root Codex session in this checkout");
      sessions.splice(0, sessions.length, ...live);
      this.sessionScope = all ? undefined : peers ? "checkout" : "caller";
    },
  };
}
