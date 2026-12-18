import { join } from "node:path";
import type { Agent } from "../sessions/agents";

export type RosterRow = Omit<Agent, "state"> & { state?: string };

export function missingWorkerRoster(root: string): RosterRow[] {
  return Array.from({ length: 34 }, (_, i) => ({
    sessionId: "private-session-" + i, id: "private-job-" + i, name: "private-project execute 1", kind: "background",
    cwd: join(root, "private-missing-" + i), state: i === 0 ? "blocked" : i === 1 ? "unrecognized" : "done",
    waitingFor: "private-message",
  }));
}
