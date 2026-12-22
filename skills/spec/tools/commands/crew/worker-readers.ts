import { systemRunner } from "../../core/run";
import { readClaudeWorkers } from "../../runtime/claude/workers";
import { readCodexWorkers } from "../../runtime/codex/workers";
import { crewHost } from "../../runtime/crew-host";
import type { WorkerReaders } from "../../runtime/worker-readings";
import { defaultClaudeHome } from "../../sessions/live";

// A Codex crew command already holds a connection. Everyone else opens one.
export const workerReaders: WorkerReaders = {
  claude: () => readClaudeWorkers(defaultClaudeHome(), systemRunner),
  codex: refs => (crewHost()?.workers ?? readCodexWorkers)(refs),
};
