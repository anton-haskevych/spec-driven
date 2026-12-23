import { workersOfRun } from "../../crew/project-crews";
import { occupies, type Crews, type CrewRun } from "../../crew/rules/crews";
import { whoDirects } from "../../crew/who-directs";
import type { LiveSession } from "../../sessions/live";

// For the crew of the whole board: the crews of single specs that nobody directs any more. Their specs stay theirs.
export function leaderlessLines(crews: Pick<Crews, "workers">, runs: readonly CrewRun[], sessions: readonly LiveSession[], own: string): string[] {
  return runs.filter(({ overseer }) => overseer === undefined || whoDirects(overseer, sessions, own).kind === "take-over").map((run) => {
    const count = workersOfRun(crews, run).filter((worker) => occupies(worker) && worker.kind === "execute").length;
    return `Overseen: ${run.spec} (no live overseer, ${count} ${count === 1 ? "worker" : "workers"})`;
  });
}
