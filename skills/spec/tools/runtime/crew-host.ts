import type { WorkerHandle } from "../crew/worker-ownership";
import type { BackgroundSession } from "../launch/background";
import { AsyncLocalStorage } from "node:async_hooks";
import type { Result } from "../core/result";
import type { Agent } from "../sessions/agents";
import type { LiveSession } from "../sessions/live";
import type { SessionRef } from "./sessions";
import type { WorkerReaders } from "./worker-readings";

export type GuardSend = <T>(issue: () => Promise<T>, boundary?: "thread/name/set" | "turn/start") => Promise<T>;
export type SaveRoot = (session: SessionRef, digest: string) => Promise<boolean>;

export interface NativeJob {
  id: string;
  name: string;
  thread: string;
  turn: string;
}

// A single verified command may traverse many existing command handlers. Bind
// its native evidence to that async call only, never to process.env or disk.
export interface SessionHost {
  inventory?(home: string, bound?: string): Result<Agent[]>;
  own: SessionRef;
  revision: string;
  sessions: LiveSession[];
  sessionScope?: "caller" | "checkout";
  planningSpec?: string;
  planPaths?: string[];
  reviewSpec?: string;
  checkPhase?: (spec: string, phase: string | undefined) => void;
}

export interface CrewHost extends SessionHost {
  waitScope?: { spec?: string };
  agents(): Result<Agent[]>;
  refresh(): Promise<void>;
  workers?: WorkerReaders["codex"];
  observeForWait?(ids: readonly string[]): Promise<Result<Agent[]>>;
  subscribe?(ids: readonly string[], wake: () => void): () => void;
  observe?(ids: readonly string[]): Promise<Result<Agent[]>>;
  history?(owner: string, root: string): Promise<string[] | undefined>;
  lastTurn(id: string): string | undefined;
  launch(input: { cwd: string; title: string; brief: string; args: readonly string[]; saveRoot?: SaveRoot; send?: GuardSend }): Promise<Result<NativeJob>>;
  stoppedBootstrap?(reservation: import("../crew/worker-ownership").WorkerReservation):
    Promise<WorkerHandle | undefined>;
  emptyRoot?(session: SessionRef, cwd: string, title: string): Promise<boolean>;
  recoverTurn?(session: SessionRef, cwd: string, title: string, digest: string): Promise<string | undefined>;
  confirm(handle: import("../crew/worker-ownership").WorkerHandle): Promise<boolean>;
}

const binding = new AsyncLocalStorage<SessionHost | CrewHost>();
export function withSessionHost<T>(host: SessionHost, work: () => T): T {
  return binding.run(host, work);
}
export const withCrewHost = withSessionHost;
export function sessionHost() {
  return binding.getStore();
}
export function crewHost() {
  const host = sessionHost();
  return host && "launch" in host ? host : undefined;
}

// A job name in the original human-readable run file must remain a single
// argv-safe token. Structured records retain the actual source and native ID.
export function crewId(ref: SessionRef) {
  return ref.source.runtime === "claude" ? ref.id : ref.source.runtime + "-" + ref.id;
}

interface Prepared {
  title: string;
  start(file: string, brief: string, saveRoot?: SaveRoot, send?: GuardSend): Promise<Result<BackgroundSession & Partial<Pick<NativeJob, "thread" | "turn">>>>;
}

export interface CrewRuntime {
  version(): string | undefined;
  prepare(cwd: string, args: readonly string[]): Result<Prepared>;
  report(id: string, session?: string): string | undefined;
  stop(id: string): void;
}
