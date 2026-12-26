import type { Result } from "../core/result";
import type { LiveSession } from "../sessions/live";
import type { HostFacts } from "./liveness";
import type { RuntimeId, SourceRef } from "./sessions";

// What one host knows about one session. A failed read says so in its facts. Whether the worker runs is livenessOf's
// answer, and which claim it holds is something no host can know.
export interface HostReading {
  // How crew records name it: the short id of a Claude session, codex-<thread> or cloud-<launch>.
  id: string;
  facts: HostFacts;
  sessionId?: string;
  title?: string;
  cwd?: string;
  createdAt?: string;
  changedAt?: string;
  // Opened by a person, not started in the background.
  tab?: true;
  // A dialog that only a person can answer.
  waitingFor?: string;
  // It stopped at the end of a turn and nothing it started can wake it.
  turnEnded?: true;
  // Somebody wrote to it after its first message.
  followedUp?: true;
  // Which turn this reading saw at its end, and how that turn ended. Another turn makes another worker of it.
  lastTurn?: string;
}

// One look at everything a host lists.
export interface HostSnapshot {
  // Also for an id that is not listed: then the facts say that nothing was found, or why that is unknown.
  of(id: string): HostReading;
  listed: readonly HostReading[];
  // Something is missing from the list and nobody can say whose it is.
  incomplete?: string;
}

// What its first message said, where it was sent from, and what the worker left when it handed off.
export interface Assignment {
  source: SourceRef;
  cwd: string;
  firstTurn: string;
  words: readonly string[];
  revision: string;
  // The line of the brief that names its work and its folder.
  headline: string;
  launchKey: string;
  shutdown?: string;
  // Whether a first message with this digest is the one that was sent.
  accepts(digest: string): boolean;
}

// Without an assignment only the session itself can answer: the record of its launch is gone.
export interface KnownWorker {
  cloudTurn?: string;
  id: string;
  title: string;
  assignment?: Assignment;
}

// Plain values. Whoever starts a session decides what it gets, the host only passes it on.
export interface StartRequest {
  cwd: string;
  title: string;
  prompt: string;
  // The skill file the prompt refers to, for a host that attaches it.
  skill?: string;
  // What it may do without asking, in the words of its own app. Without them the app's default applies.
  permissions?: string;
  // A file whose text stays with the session for its whole life.
  brief?: string;
}

// What finds a start again when its reply got lost.
export interface StartIdentity {
  cloudTurn?: string;
  title: string;
  cwd: string;
  sentAt?: string;
  // Codex names the session before its first message goes out. The digest is that message's.
  thread?: { id: string; digest: string };
  // Ids that are known to belong to other work.
  others?: ReadonlySet<string>;
}

// The caller's last check before a write that can't be taken back. `issue` sends at once and never waits, so it can run
// under the caller's lock. A reason means that nothing was sent.
export type SendGate<About> = (about: About, issue: () => void) => Promise<string | undefined>;

export interface FoundStart {
  id: string;
  sessionId?: string;
  firstTurn?: string;
  createdAt?: string;
}
export type StartOutcome =
  | { kind: "started"; worker: FoundStart }
  | { kind: "not-started"; reason: string }
  // It may run. Look it up before anything is started again.
  | { kind: "uncertain"; reason: string };
export type StartLookup =
  | { kind: "found"; worker: FoundStart }
  // It isn't there and can't start any more. The host may have to take back what still waits for that.
  | { kind: "absent" }
  | { kind: "unknown"; reason: string };

export interface Message {
  stop?: true;
  text: string;
  // It wakes a worker that stopped. Without it only a running turn takes the message.
  resume: boolean;
  // The skill file a resumed worker has to open.
  skill?: string;
}

// What finds a message again when its reply got lost. Every value is a digest, never the text.
export interface SendAttempt {
  cloudTurn?: string;
  stop?: true;
  resume: boolean;
  turns: string;
  // What the worker had been told before it.
  boundary: string;
  input: string;
  // The turn the host named when it took the message.
  accepted?: string;
  // What a worker in the cloud confirms.
  number?: number;
}
export type SendOutcome =
  | { kind: "busy"; reason: string }
  | { kind: "ended"; reason: string }
  // With a turn the host only took it, and findSend tells whether it arrived. Without one it has arrived.
  | { kind: "delivered"; turn?: string }
  | { kind: "not-delivered"; reason: string }
  // It may have arrived. Never send it again before it was looked up.
  | { kind: "uncertain"; reason: string };
export type SendLookup = { kind: "found" } | { kind: "absent" } | { kind: "unknown"; reason: string };

export type Receipt = (session: string, turn: string) => string | undefined;
export type Approval = (session: string, turn: string, waiting: boolean) => void;

export type HostKey = RuntimeId | "claude-cloud" | "codex-cloud";

// Everything the crew does to workers of one host. It knows nothing of crews, claims or reservations.
export interface WorkerHost {
  readonly name: HostKey;
  version?(): string | undefined;
  start(request: StartRequest, gate: SendGate<StartIdentity>, receipt?: Receipt): Promise<StartOutcome>;
  // While the process that sent it may still run, a start that is not there yet is unknown, never absent.
  find(start: StartIdentity, launcherExited: boolean): Promise<StartLookup>;
  // One reading per known worker, in the same order.
  list(known: readonly KnownWorker[]): Promise<HostReading[]>;
  // For a decision under a lock. Only a host that answers at once has it.
  listNow?(): HostSnapshot;
  send(worker: KnownWorker, message: Message, gate: SendGate<SendAttempt>): Promise<SendOutcome>;
  findSend(worker: KnownWorker, attempt: SendAttempt): Promise<SendLookup>;
  stop(worker: KnownWorker): Promise<Result<true>>;
  // Whoever is open in this app, for one that lists them in no file.
  sessions?: import("./read-sessions").SessionReader;
  openSessions?(): Promise<Result<LiveSession[]>>;
  // Whether another session of this app started this one to help it, for an app where a helper runs commands as itself.
  isHelper?(session: string): Promise<Result<boolean>>;
  lastWords(worker: KnownWorker): Promise<string | undefined>;
  // Taken while the worker ends its own session, for a host that can't show later that nothing of it still runs. The
  // assignment brings it back as `shutdown`.
  endProof?(worker: KnownWorker): Promise<string | undefined>;
  // Calls back when one of these workers may have changed. It only shortens a wait, nothing depends on it.
  hint?(ids: readonly string[], wake: () => void): { ready: Promise<void>; close(): void };
}

export interface CloudNative extends Pick<WorkerHost, "stop"> {
  start(request: StartRequest, gate: SendGate<StartIdentity>, receipt?: Receipt, approval?: Approval): Promise<StartOutcome>;
  send(worker: KnownWorker, message: Message, gate: SendGate<SendAttempt>, approval?: Approval): Promise<SendOutcome>;
  unavailable?: string;
  forHome?(home: string): CloudNative;
  trailer?: (raw: string) => string | undefined;
  name: Exclude<HostKey, RuntimeId>;
  session(raw: string): string | undefined;
  reference(session: string): string;
  instructions: string;
  usage: {
    label: string;
    read(home: string, now: number): { usedPercent: number; readAt: number } | undefined;
    refresh?(run: import("../core/run").AsyncRunner["run"], home: string): Promise<void>;
    line(limit: { usedPercent: number; readAt: number } | undefined, now: number): string;
  };
}

export type WorkerHosts = { [Key in HostKey]: Key extends RuntimeId ? WorkerHost : CloudNative };
