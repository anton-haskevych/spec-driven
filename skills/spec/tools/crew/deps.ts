import type { BoardInputs } from "../board/inputs";
import type { Env } from "../core/env";
import type { Result } from "../core/result";
import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../core/run";
import type { OpenUpkeep } from "../sync/keep-current";
import type { PlaceFn } from "../launch/place-for-launch";
import type { WorkerHost, WorkerHosts } from "../runtime/worker-host";
import { defaultClaudeHome, loadLiveSessions, type LiveSession } from "../sessions/live";
import { psProcStarts } from "../sessions/proc-starts";

export interface CrewDeps {
  place?: PlaceFn;
  observeBoard?(after?: number): Promise<Result<BoardInputs>>;
  runner: Runner;
  asyncRunner: AsyncRunner;
  // Keeps the project in step with the remote. Tests put a hub of their own here.
  upkeep?: OpenUpkeep;
  claudeHome: string;
  env: Env;
  now: () => Date;
  liveSessions: () => Result<LiveSession[]>;
  // An entry point supplies both. Which one a worker belongs to comes from its record, never from who asks.
  hosts: WorkerHosts;
  // Claude with another folder than this session's own, for a worker that was started from there.
  claudeAt?(home: string): WorkerHost;
}

export function systemCrewDeps(hosts: WorkerHosts): CrewDeps {
  const claudeHome = defaultClaudeHome();
  return {
    hosts,
    runner: systemRunner,
    asyncRunner: systemAsyncRunner,
    claudeHome,
    env: process.env,
    now: () => new Date(),
    liveSessions: () => loadLiveSessions(claudeHome, psProcStarts(systemRunner)),
  };
}
