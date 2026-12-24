import type { Env } from "../../core/env";
import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../../core/run";
import { claudeVersion } from "../../runtime/claude/background";
import { cloudHost } from "../../runtime/claude/cloud-host";
import { claudeHost } from "../../runtime/claude/worker-host";
import { readClaudeWorkers } from "../../runtime/claude/workers";
import { codexHost } from "../../runtime/codex/worker-host";
import type { WorkerHosts } from "../../runtime/worker-host";
import { defaultClaudeHome } from "../../sessions/live";

export function claudeOn(runner: Runner, env: Env, background: AsyncRunner = { run: async (...args) => runner.run(...args) }, home = defaultClaudeHome(env)) {
  const now = () => new Date();
  // Naming the usual folder isn't the same to Claude as naming none.
  const folder = home === defaultClaudeHome({}) ? undefined : home;
  const inFolder: AsyncRunner["run"] = (argv, options) => background.run(argv, { ...options, env: { ...options?.env, CLAUDE_CONFIG_DIR: folder } });
  return claudeHost({ home, now, env, run: home === defaultClaudeHome(env) ? background.run : inFolder,
    version: () => claudeVersion(runner),
    listNow: () => readClaudeWorkers(home, runner, now()) });
}

export const claudeAt = (home: string) => claudeOn(systemRunner, process.env, systemAsyncRunner, home);

export const workerHosts: WorkerHosts = { claude: claudeOn(systemRunner, process.env, systemAsyncRunner), codex: codexHost(), "claude-cloud": cloudHost };
