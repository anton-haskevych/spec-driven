import { systemRunner } from "../../core/run";
import { claudeHost } from "../../runtime/claude/worker-host";
import { codexHost } from "../../runtime/codex/workers";
import { crewHost } from "../../runtime/crew-host";
import type { WorkerHosts } from "../../runtime/worker-host";
import { defaultClaudeHome } from "../../sessions/live";

export const workerHosts: WorkerHosts = {
  claude: claudeHost(defaultClaudeHome(), systemRunner),
  // A Codex crew command already holds a connection. Everyone else opens one.
  codex: { ...codexHost, list: known => (crewHost()?.workers ?? codexHost.list)(known) },
};
