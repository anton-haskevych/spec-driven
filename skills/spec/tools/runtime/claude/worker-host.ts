import type { Runner } from "../../core/run";
import type { WorkerHost } from "../worker-host";
import { readClaudeWorkers } from "./workers";

export function claudeHost(home: string, runner: Runner, now: () => Date = () => new Date()): WorkerHost {
  const listNow = () => readClaudeWorkers(home, runner, now());
  return {
    name: "claude",
    listNow,
    async list(known) {
      const { of } = listNow();
      return known.map(({ id }) => of(id));
    },
  };
}
