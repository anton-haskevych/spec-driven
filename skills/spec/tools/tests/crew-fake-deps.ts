import { join } from "node:path";
import type { Runner } from "../core/run";
import type { CrewDeps } from "../crew/deps";
import type { ClaudeWorkers } from "../runtime/worker-readings";
import { endedJob } from "../sessions/agents";
import type { LiveSession } from "../sessions/live";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { enrolled } from "./machine-fixture";
import { asyncStubRunner, gitStub, stubRunner, type CannedRuns } from "./stub-runner";

export const CREW_NOW = new Date("2026-10-12T22:00:00-07:00");

export type CrewDepsOverrides = Partial<CrewDeps> & { sessions?: LiveSession[] };

export function crewDepsOn(runner: Runner, overrides: CrewDepsOverrides = {}): CrewDeps {
  const { sessions = [], ...rest } = overrides;
  const other = asyncStubRunner([]);
  const deps: CrewDeps = {
    runner,
    machine: { host: "mac", directory: common => enrolled(common, [common], [CLAUDE_CODE_SOURCE]).directory },
    asyncRunner: { run: async (argv, options) => argv[0] === "claude" ? runner.run(argv, options) : other.run(argv, options) },
    claudeHome: "/nonexistent-claude-home",
    env: {},
    now: () => CREW_NOW,
    liveSessions: () => ({ ok: true, value: sessions }),
    agents: () => ({ ok: true, value: [] }),
    workers: { claude: () => claudeWorkersIn(deps), codex: async refs => refs.map(() => ({ runtime: "codex", turn: { unread: "no Codex in this test" } })) },
    ...rest,
  };
  return deps;
}

// The job files as the test's own roster describes them. A job that has not finished has a live process.
// A test about a worker that died without finishing reads a real home with readClaudeWorkers instead.
export function claudeWorkersIn(deps: CrewDeps): ClaudeWorkers {
  const jobs = deps.machine?.inventory?.() ?? deps.agents();
  if (!jobs.ok) return { jobs: new Map(), processes: [], processesUnread: jobs.reason };
  const own = deps.env.CLAUDE_CODE_SESSION_ID;
  return {
    jobs: new Map(jobs.value.flatMap(job => job.id ? [[job.id, { sessionId: job.sessionId, cwd: job.cwd, settled: endedJob(job), updatedAt: "2026-10-01T00:00:00Z" }] as const] : [])),
    processes: [...own ? [{ sessionId: own, state: "live" as const }] : [],
      ...jobs.value.filter(job => !endedJob(job)).map(job => ({ sessionId: job.sessionId, ...(job.id && { jobId: job.id }), state: "live" as const, ...(job.waitingFor && { waitingFor: job.waitingFor }) }))],
  };
}

// No git at all: the checkout at `root` answers from gitStub, its common dir `<root>/.git`; `claude …` answers
// from `claude` by argv prefix, and fails when nothing matches.
export function fastCrewDeps(root: string, overrides: CrewDepsOverrides & { claude?: CannedRuns; gitAnswers?: CannedRuns } = {}): CrewDeps & { runner: Runner & { calls: string[][] } } {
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
