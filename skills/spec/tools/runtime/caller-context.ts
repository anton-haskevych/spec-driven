import { AsyncLocalStorage } from "node:async_hooks";
import type { LiveSession } from "../sessions/live";
import type { SessionRef } from "./sessions";

// Who runs the current command, on a host that has to be asked for it. A Claude session is known by its environment and
// binds nothing. It is bound to that one async call, never to process.env or disk.
export interface CallerContext {
  own: SessionRef;
  revision: string;
  sessions: LiveSession[];
  sessionScope?: "caller" | "checkout";
  planningSpec?: string;
  planPaths?: string[];
  reviewSpec?: string;
  checkPhase?: (spec: string, phase: string | undefined) => void;
  // An overseer or an assigned worker. It never takes a phase on its own.
  crew?: true;
  waitScope?: { spec?: string };
  // Reads the sessions again.
  refresh?(): Promise<void>;
  // What a former overseer said, for the one that takes over.
  history?(owner: string, root: string): Promise<string[] | undefined>;
}

const binding = new AsyncLocalStorage<CallerContext>();

export function withCaller<T>(caller: CallerContext, work: () => T): T {
  return binding.run(caller, work);
}

export function callerContext(): CallerContext | undefined {
  return binding.getStore();
}
