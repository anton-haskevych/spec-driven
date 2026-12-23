import { join } from "node:path";
import type { Runner } from "../core/run";
import type { CrewDeps } from "../crew/deps";
import type { Result } from "../core/result";
import { snapshotOf } from "../runtime/claude/snapshot";
import type { HostSnapshot, WorkerHost } from "../runtime/worker-host";
import type { LiveSession } from "../sessions/live";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { enrolled } from "./machine-fixture";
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
}

// `agents` is what the fake Claude lists. A test may replace it later.
export interface FakeCrewDeps extends CrewDeps { agents: () => Result<Agent[]> }
export type CrewDepsOverrides = Partial<FakeCrewDeps> & { sessions?: LiveSession[] };

export const noCodex: WorkerHost = { name: "codex", list: async known => known.map(({ id }) => ({ id, facts: { runtime: "codex", turn: { unread: "no Codex in this test" } } })) };
export const stoppedCodex: WorkerHost = { name: "codex", list: async known => known.map(({ id }) => ({ id, facts: { runtime: "codex", turn: "finished", shutdown: "verified" } })) };

export function claudeHostOf(listNow: () => HostSnapshot): WorkerHost {
  return { name: "claude", listNow, list: async known => known.map(({ id }) => listNow().of(id)) };
}

export function crewDepsOn(runner: Runner, overrides: CrewDepsOverrides = {}): FakeCrewDeps {
  const { sessions = [], ...rest } = overrides;
  const other = asyncStubRunner([]);
  const deps: FakeCrewDeps = {
    runner,
    machine: { host: "mac", directory: common => enrolled(common, [common], [CLAUDE_CODE_SOURCE]).directory },
    asyncRunner: { run: async (argv, options) => argv[0] === "claude" ? runner.run(argv, options) : other.run(argv, options) },
    claudeHome: "/nonexistent-claude-home",
    env: {},
    now: () => CREW_NOW,
    liveSessions: () => ({ ok: true, value: sessions }),
    agents: () => ({ ok: true, value: [] }),
    hosts: { claude: claudeHostOf(() => listedBy(deps)), codex: noCodex },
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
  const jobs = rows.flatMap(({ id, sessionId, cwd, name, state, waitingFor, updatedAt = LONG_AGO, ...more }) => id
    ? [[id, { sessionId, cwd, name, updatedAt, settled: ended({ sessionId, cwd, state, ...more }), asking: state === "blocked" && !waitingFor }] as const] : []);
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
