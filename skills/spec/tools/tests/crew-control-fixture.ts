import type { Result } from "../core/result";
import { type WorkerControlPort } from "./support/crew/worker-control";
import type { OwnedWorker, WorkerHandle } from "../crew/worker-ownership";
import { observeWorker, type WorkerReads } from "../runtime/codex/worker-observe";

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
type Request = Parameters<WorkerControlPort["control"]>[0];
export function fixture(owned: OwnedWorker, status: "inProgress" | "completed" = "completed") {
  const handle: WorkerHandle = structuredClone(owned.handle);
  const calls: Request[] = [];
  const state = { scans: 0, resumed: false, dirty: false, approval: false, children: false };
  const reads: WorkerReads = {
    handle,
    async read(request) {
      switch (request.method) {
        case "thread/read": return ok({ thread: {
          id: "worker", cwd: "/work/alpha", parentThreadId: null, forkedFromId: null, updatedAt: 100,
          status: status === "completed" ? { type: "idle" }
            : { type: "active", activeFlags: state.approval ? ["waitingOnApproval"] : [] },
        } });
        case "thread/turns/list": {
          const data = [{ id: "first", status }];
          if (state.resumed) data.unshift({ id: "later", status });
          return ok({ data, nextCursor: null });
        }
        case "thread/backgroundTerminals/list": return ok({ data: [], nextCursor: null });
        case "thread/items/list": return ok({ data: [{ turnId: "first",
          item: { type: "agentMessage", id: "msg", phase: "final_answer", text: "Crew: needs you 0 · next nothing" },
        }], nextCursor: null });
      }
    },
    processes: async () => ok({ handle, foreground: "clear", descendants: state.children ? "present" : "clear" }),
    closeOut: async () => ok({ handle, facts: {
      kind: "execute", tree: "/work/alpha", dirty: state.dirty, pushed: true, handedOff: true, claimLive: false,
    } }),
  };
  const port: WorkerControlPort = {
    handle,
    observe: (expected, signal) => {
      state.scans++;
      return observeWorker(expected, reads, signal);
    },
    control: async request => {
      calls.push(request);
      return ok({ ...request, outcome: "acknowledged" });
    },
  };
  return { port, calls, state };
}
