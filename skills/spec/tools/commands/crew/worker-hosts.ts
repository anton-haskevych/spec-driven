import type { Env } from "../../core/env";
import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../../core/run";
import { claudeVersion } from "../../runtime/claude/background";
import { claudeHost } from "../../runtime/claude/worker-host";
import { readClaudeWorkers } from "../../runtime/claude/workers";
import { codexHost } from "../../runtime/codex/worker-host";
import type { WorkerHosts } from "../../runtime/worker-host";
import { defaultClaudeHome } from "../../sessions/live";

export function claudeOn(runner: Runner, env: Env, background: AsyncRunner = { run: async (...args) => runner.run(...args) }) {
  const home = defaultClaudeHome();
  const now = () => new Date();
  return claudeHost({ home, now, env, run: background.run,
    version: () => claudeVersion(runner),
    listNow: () => readClaudeWorkers(home, runner, now()) });
}

export const workerHosts: WorkerHosts = { claude: claudeOn(systemRunner, process.env, systemAsyncRunner), codex: codexHost() };
