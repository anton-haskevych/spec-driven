import type { CrewWaitDeps } from "../commands/crew/wait";
import type { PollClock } from "../pr/babysit/poll";
import type { Runner } from "../core/run";
import type { Agent } from "../sessions/agents";
import { fastCrewDeps } from "./crew-fake-deps";
import { env } from "./crew-tick-fast";
import { fakeClock } from "./fake-clock";

// What `crew wait` reads: this test's own Git answers, and the listed jobs as Claude's files would show them.
export function waitDeps(root: string, { runner, clock = fakeClock(), jobs = [] }: { runner: Runner; clock?: PollClock; jobs?: Agent[] }): CrewWaitDeps {
  return { ...fastCrewDeps(root, { env, agents: () => ({ ok: true, value: jobs }) }), runner, asyncRunner: { run: async (...args) => runner.run(...args) }, clock };
}
