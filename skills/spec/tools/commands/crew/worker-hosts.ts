import type { Env } from "../../core/env";
import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../../core/run";
import { claudeVersion } from "../../runtime/claude/background";
import { cloudHost } from "../../runtime/claude/cloud-host";
import { claudeHost } from "../../runtime/claude/worker-host";
import { readClaudeWorkers } from "../../runtime/claude/workers";
import { claudeChat } from "../../runtime/claude/overseer-chat";
import { codexChat } from "../../runtime/codex/overseer-chat";
import { codexHost } from "../../runtime/codex/worker-host";
import { appOf } from "../../runtime/identity";
import type { ChatOf } from "../../runtime/overseer-chat";
import { systemTerminal, type TerminalRunner } from "../../core/run-in-terminal";
import type { WorkerHosts } from "../../runtime/worker-host";
import { defaultClaudeHome } from "../../sessions/live";

// Naming the usual folder isn't the same to Claude as naming none.
const folderOf = (home: string) => ({ CLAUDE_CONFIG_DIR: home === defaultClaudeHome({}) ? undefined : home });

// Claude's cloud for whoever is logged in there. The session's own folder needs no name.
export function cloudOn(env: Env, terminal: TerminalRunner = systemTerminal, background: AsyncRunner = systemAsyncRunner, home = defaultClaudeHome(env)) {
  const more = home === defaultClaudeHome(env) ? {} : folderOf(home);
  return cloudHost({ terminal: (argv, options) => terminal.run(argv, { ...options, env: { ...options.env, ...more } }),
    run: (argv, options) => background.run(argv, { ...options, env: { ...options?.env, ...more } }) });
}

export function claudeOn(runner: Runner, env: Env, background: AsyncRunner = { run: async (...args) => runner.run(...args) }, home = defaultClaudeHome(env)) {
  const now = () => new Date();
  const inFolder: AsyncRunner["run"] = (argv, options) => background.run(argv, { ...options, env: { ...options?.env, ...folderOf(home) } });
  return claudeHost({ home, now, env, run: home === defaultClaudeHome(env) ? background.run : inFolder,
    version: () => claudeVersion(runner),
    listNow: () => readClaudeWorkers(home, runner, now()) });
}

export const claudeAt = (home: string) => claudeOn(systemRunner, process.env, systemAsyncRunner, home);
export const cloudAt = (home: string) => cloudOn(process.env, systemTerminal, systemAsyncRunner, home);

export const workerHosts: WorkerHosts = { claude: claudeOn(systemRunner, process.env, systemAsyncRunner), codex: codexHost(), "claude-cloud": cloudOn(process.env) };

export const overseerChat: ChatOf = (session, home = defaultClaudeHome(process.env)) => {
  const app = appOf(session);
  switch (app) {
    case "claude": return claudeChat(home);
    case "codex": return codexChat();
  }
};
