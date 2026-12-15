import type { Result } from "../core/result";
import type { WorkerHandle } from "../crew/worker-ownership";
import type { WorkerReconnectPorts } from "./support/runtime/codex/worker-reconnect";
import type { worldFixture } from "./crew-world-schedule-fixture";

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
type Request = Parameters<WorkerReconnectPorts["request"]>[0];

export function reconnectFixture(controller: ReturnType<typeof worldFixture>) {
  const { session, ack, choice, deps } = controller;
  const cwd = choice.assignment.path;
  const calls: Request[] = [];
  const proofs: WorkerHandle[] = [];
  const state = {
    report: "Crew: needs you 0 · next nothing",
    loaded: false, status: "inProgress", flags: Array<string>(), later: false,
    actions: Array<Record<string, unknown>>(), child: false, pushed: true, claimLive: false,
  };
  const thread = () => ({
    id: session.id, cwd, parentThreadId: null, forkedFromId: null, updatedAt: 50,
    source: "vscode", threadSource: "user",
    status: !state.loaded ? { type: "notLoaded" } : state.status === "inProgress"
      ? { type: "active", activeFlags: state.flags } : { type: "idle" },
  });
  const ports: WorkerReconnectPorts = {
    source: { ...deps.codex.source },
    read: deps.read,
    async request(request) {
      calls.push(request);
      switch (request.method) {
        case "thread/read": return ok({ thread: thread() });
        case "thread/resume":
          state.loaded = true;
          return ok({ cwd, thread: thread() });
        case "thread/turns/list":
          if (!state.loaded) return { ok: false, reason: "unloaded" };
          if (state.later && !request.cursor) return ok({ data: [{ id: "user", status: "inProgress" }], nextCursor: "prior" });
          return ok({ data: [{ id: ack.id, status: state.status }], nextCursor: null });
        case "thread/backgroundTerminals/list": return ok({ data: [], nextCursor: null });
        case "thread/items/list": return ok({ data: [{ turnId: ack.id, item: {
          id: "report", type: "agentMessage", phase: "final_answer", text: state.report,
        } }, ...state.actions.map(item => ({ turnId: ack.id, item }))], nextCursor: null });
      }
    },
    evidence: handle => ({
      async processes() {
        proofs.push(handle);
        return ok({ handle, foreground: "clear", descendants: state.child ? "present" : "clear" });
      },
      async closeOut() {
        const { pushed, claimLive } = state;
        proofs.push(handle);
        return ok({ handle, facts: choice.target.kind === "babysit" ? { kind: "babysit", claimLive }
          : { kind: "execute", tree: cwd, dirty: false, pushed, handedOff: true, claimLive } });
      },
    }),
  };
  return { state, calls, proofs, ports, thread };
}
