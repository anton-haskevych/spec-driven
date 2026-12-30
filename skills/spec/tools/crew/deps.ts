import type { Seamed } from "../core/git-seams";
import { onDemand } from "../core/on-demand";
import { join } from "node:path";
import type { BoardInputs } from "../board/inputs";
import type { Env } from "../core/env";
import type { Result } from "../core/result";
import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../core/run";
import type { OpenUpkeep } from "../sync/keep-current";
import type { StartLook } from "../sync/look-soon";
import type { PlaceFn } from "../launch/place-for-launch";
import { inspectCandidate } from "../runtime/package/candidate";
import type { ChatOf } from "../runtime/overseer-chat";
import type { WorkerHost, WorkerHosts } from "../runtime/worker-host";
import { defaultClaudeHome, loadLiveSessions, type LiveSession } from "../sessions/live";
import { ownSessionId } from "../sessions/own";
import { psProcStarts } from "../sessions/proc-starts";

export interface CrewDeps extends Seamed {
  place?: PlaceFn;
  observeBoard?(after?: number): Promise<Result<BoardInputs>>;
  runner: Runner;
  asyncRunner: AsyncRunner;
  carryRunner?: AsyncRunner;
  // Keeps the project in step with the remote. Tests put a hub of their own here.
  upkeep?: OpenUpkeep;
  // Starts a look at the remote behind a command. Tests start nothing.
  startLook?: StartLook;
  claudeHome: string;
  env: Env;
  now: () => Date;
  liveSessions: () => Result<LiveSession[]>;
  // An entry point supplies both. Which one a worker belongs to comes from its record, never from who asks.
  hosts: WorkerHosts;
  // The chat of a session that ran a crew, in whichever app.
  chatOf: ChatOf;
  // The plugin this process runs, or what its package lacks. A Codex worker compares its own with it.
  plugin(): Result<{ root: string; revision: string }>;
  // Starts removing the folders of finished work. Tests start nothing.
  sweepFolders?(root: string): void;
  // Claude with another folder than this session's own, for a worker that was started from there.
  claudeAt?(home: string): WorkerHost;
  cloudAt?(home: string): WorkerHosts["claude-cloud"];
}

export type CrewObservation = Pick<CrewDeps, "hosts" | "runner" | "env" | "now" | "claudeHome" | "claudeAt" | "cloudAt">;

export const runningPlugin = onDemand(() => inspectCandidate(join(import.meta.dir, "../../../..")));

export function systemCrewDeps(hosts: WorkerHosts, chatOf: ChatOf): CrewDeps {
  const claudeHome = defaultClaudeHome();
  return {
    hosts,
    chatOf,
    runner: systemRunner,
    asyncRunner: systemAsyncRunner,
    claudeHome,
    env: process.env,
    now: () => new Date(),
    plugin: runningPlugin,
    liveSessions: () => loadLiveSessions(claudeHome, psProcStarts(systemRunner), ownSessionId(process.env)),
  };
}
