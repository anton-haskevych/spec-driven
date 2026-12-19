import { join } from "node:path";
import type { Runner } from "../core/run";
import type { CrewDeps } from "../crew/deps";
import type { LiveSession } from "../sessions/live";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { enrolled } from "./machine-fixture";
import { asyncStubRunner, gitStub, stubRunner, type CannedRuns } from "./stub-runner";

export const CREW_NOW = new Date("2026-10-12T22:00:00-07:00");

export type CrewDepsOverrides = Partial<CrewDeps> & { sessions?: LiveSession[] };

export function crewDepsOn(runner: Runner, overrides: CrewDepsOverrides = {}): CrewDeps {
  const { sessions = [], ...rest } = overrides;
  const other = asyncStubRunner([]);
  return {
    runner,
    machine: { host: "mac", directory: common => enrolled(common, [common], [CLAUDE_CODE_SOURCE]).directory },
    asyncRunner: { run: async (argv, options) => argv[0] === "claude" ? runner.run(argv, options) : other.run(argv, options) },
    claudeHome: "/nonexistent-claude-home",
    env: {},
    now: () => CREW_NOW,
    liveSessions: () => ({ ok: true, value: sessions }),
    agents: () => ({ ok: true, value: [] }),
    ...rest,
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
  return { ...crewDepsOn(runner, rest), runner };
}
