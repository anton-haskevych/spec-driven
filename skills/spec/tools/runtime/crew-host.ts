import { AsyncLocalStorage } from "node:async_hooks";
import type { LiveSession } from "../sessions/live";
import type { SessionRef } from "./sessions";

// A single verified command may traverse many existing command handlers. Bind
// its native evidence to that async call only, never to process.env or disk.
export interface SessionHost {
  own: SessionRef;
  revision: string;
  sessions: LiveSession[];
  sessionScope?: "caller" | "checkout";
  planningSpec?: string;
  planPaths?: string[];
  reviewSpec?: string;
  checkPhase?: (spec: string, phase: string | undefined) => void;
}

// The caller of a crew command, on a host that has to be asked who else is there.
export interface CrewHost extends SessionHost {
  crew: true;
  waitScope?: { spec?: string };
  refresh(): Promise<void>;
  history?(owner: string, root: string): Promise<string[] | undefined>;
}

const binding = new AsyncLocalStorage<SessionHost | CrewHost>();
export function withSessionHost<T>(host: SessionHost, work: () => T): T {
  return binding.run(host, work);
}
export function sessionHost() {
  return binding.getStore();
}
export function crewHost() {
  const host = sessionHost();
  return host && "crew" in host ? host : undefined;
}
