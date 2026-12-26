import { join } from "node:path";
import type { Runner } from "../core/run";
import type { CrewDeps } from "../crew/deps";
import type { Result } from "../core/result";
import { codexCloudHost } from "../runtime/codex/cloud-host";
import { cloudHost } from "../runtime/claude/cloud-host";
import { claudeHost, type ClaudeHostDeps } from "../runtime/claude/worker-host";
import { snapshotOf } from "../runtime/claude/snapshot";
import type { OverseerChat } from "../runtime/overseer-chat";
import type { HostSnapshot, WorkerHost } from "../runtime/worker-host";
import type { LiveSession } from "../sessions/live";
import { asyncStubRunner, gitStub, stubRunner, type CannedRuns } from "./stub-runner";

export const CREW_NOW = new Date("2026-10-12T22:00:00-07:00");

// One row of the fake Claude: a background job, or a tab when it has no id.
export interface Agent {
  id?: string;
  sessionId: string;
  name?: string;
  cwd: string;
  kind: string;
  status?: string;
  state?: "working" | "done" | "blocked" | "stopped" | "failed" | "unknown";
  waitingFor?: string;
  updatedAt?: string;
  createdAt?: string;
}

// `agents` is what the fake Claude lists. A test may replace it later.
export interface FakeCrewDeps extends CrewDeps { agents: () => Result<Agent[]> }
export type CrewDepsOverrides = Partial<FakeCrewDeps> & { sessions?: LiveSession[] };

const unreadable = async () => ({ ok: false as const, reason: "no chats in this test" });
export const unreadableChat: OverseerChat = { messages: unreadable, permissions: unreadable, show: async (session) => ({ command: `claude attach ${session}` }) };

const silent = { start: async () => ({ kind: "not-started" as const, reason: "no Codex in this test" }), find: async () => ({ kind: "unknown" as const, reason: "no Codex in this test" }),
  send: async () => ({ kind: "not-delivered" as const, reason: "no Codex in this test" }), findSend: async () => ({ kind: "unknown" as const, reason: "no Codex in this test" }),
  stop: async () => ({ ok: true as const, value: true as const }), lastWords: async () => undefined };
export const noCodex: WorkerHost = { ...silent, name: "codex", list: async known => known.map(({ id }) => ({ id, facts: { runtime: "codex", turn: { unread: "no Codex in this test" } } })) };
export const stoppedCodex: WorkerHost = { ...noCodex, list: async known => known.map(({ id }) => ({ id, facts: { runtime: "codex", turn: "finished", shutdown: "verified" } })) };

// Nobody asked for the cloud, so whoever calls it breaks the test: a launch, a tick, a wait, a message or a takeover.
const touched = (): never => { throw Error("Claude's cloud was called, and nobody asked for it"); };
export const forbiddenCloud = { ...cloudHost({ terminal: touched, run: touched }), start: touched, send: touched, stop: touched };

const unexpectedCodex = (): never => { throw Error("unexpected Codex Cloud call"); };
export const forbiddenCodexCloud = { ...codexCloudHost(unexpectedCodex), start: unexpectedCodex, send: unexpectedCodex, stop: unexpectedCodex };

// The real Claude adapter over a list the test gives it. Every `claude` command goes to `runner`.
export function claudeHostOf(listNow: () => HostSnapshot, runner: () => Pick<Runner, "run"> = () => stubRunner([]), more: Partial<ClaudeHostDeps> = {}): WorkerHost {
  return claudeHost({ home: "/nonexistent-claude-home", env: {}, now: () => CREW_NOW, run: async (argv, options) => runner().run(argv, options), listNow,
    version: () => runner().run(["claude", "--version"]).stdout.trim() || undefined, ...more });
}

// The same, with the commands and the clock of these deps.
export const claudeIn = (deps: () => Pick<CrewDeps, "runner" | "asyncRunner" | "now">, listNow: () => HostSnapshot) =>
  claudeHostOf(listNow, () => deps().runner, { now: () => deps().now(), run: (argv, options) => deps().asyncRunner.run(argv, options) });

export function crewDepsOn(runner: Runner, overrides: CrewDepsOverrides = {}): FakeCrewDeps {
  const { sessions = [], ...rest } = overrides;
  const other = asyncStubRunner([]);
  const deps: FakeCrewDeps = {
    runner,
    asyncRunner: { run: async (argv, options) => argv[0] === "claude" ? runner.run(argv, options) : other.run(argv, options) },
    claudeHome: "/nonexistent-claude-home",
    env: {},
    now: () => CREW_NOW,
    plugin: () => ({ ok: true, value: { root: "/plugin", revision: "r" } }),
    liveSessions: () => ({ ok: true, value: sessions }),
    agents: () => ({ ok: true, value: [] }),
    // Never empty by itself, so a test that forgets it reads that the chat can't be read.
    chatOf: () => unreadableChat,
    hosts: { claude: claudeIn(() => deps, () => listedBy(deps)), codex: noCodex, "claude-cloud": forbiddenCloud, "codex-cloud": forbiddenCodexCloud },
    ...rest,
  };
  return deps;
}

const LONG_AGO = "2026-10-01T00:00:00Z";
const ended = ({ state }: Agent) => state === "done" || state === "stopped" || state === "failed";

// The files behind the test's rows. A job that has not finished has a live process, or an idle one once it ended its
// turn on text. A test about a worker that died without finishing reads a real home with readClaudeWorkers instead.
function listedBy(deps: FakeCrewDeps): HostSnapshot {
  const listed = deps.agents();
  if (!listed.ok) return snapshotOf({ jobs: new Map(), processes: [], processesUnread: listed.reason, incomplete: listed.reason }, deps.now());
  const own = deps.env.CLAUDE_CODE_SESSION_ID;
  const rows = listed.value;
  const jobs = rows.flatMap(({ id, sessionId, cwd, name, state, waitingFor, updatedAt = LONG_AGO, createdAt, ...more }) => id
    ? [[id, { sessionId, cwd, name, updatedAt, createdAt, settled: ended({ sessionId, cwd, state, ...more }), asking: state === "blocked" && !waitingFor }] as const] : []);
  return snapshotOf({
    jobs: new Map(jobs),
    processes: [...own ? [{ sessionId: own, state: "live" as const }] : [],
      ...rows.filter(row => row.sessionId !== own && !ended(row)).map(({ id, sessionId, name, cwd, state, status, waitingFor }) => ({ sessionId, name, cwd, ...(id && { jobId: id }),
        state: (id ? state === "blocked" && !waitingFor : status === "idle") ? "idle" as const : "live" as const, ...(waitingFor && { waitingFor }) }))],
  }, deps.now());
}

// No git at all: the checkout at `root` answers from gitStub, its common dir `<root>/.git`; `claude …` answers
// from `claude` by argv prefix, and fails when nothing matches.
export function fastCrewDeps(root: string, overrides: CrewDepsOverrides & { claude?: CannedRuns; gitAnswers?: CannedRuns } = {}): FakeCrewDeps & { runner: Runner & { calls: string[][] } } {
  const { claude = [], gitAnswers, ...rest } = overrides;
  const git = gitStub({ commonDir: join(root, ".git"), toplevel: root, answers: gitAnswers });
  const claudeRuns = stubRunner(claude);
  const calls: string[][] = [];
  const runner: Runner & { calls: string[][] } = {
    calls,
    run(argv, options) {
      calls.push([...argv]);
      return argv[0] === "claude" ? claudeRuns.run(argv, options) : git.run(argv, options);
    },
  };
  return Object.assign(crewDepsOn(runner, rest), { runner });
}
