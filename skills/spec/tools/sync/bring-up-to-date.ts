import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../core/run";
import { betweenWrites } from "../workspaces/admission";
import { openUpkeep, type Need } from "./keep-current";

// Commands read what the hub has. It is at most this old when a command begins.
const EVERY_MS = 15_000;
// GitHub is slow and counts its calls, and a crew that waits keeps the PRs newer than this.
const PULLS_EVERY_MS = 120_000;
// Another session's round takes a second or two. One that hangs isn't waited for.
const PATIENCE_MS = 5_000;

interface Runners {
  runner: Runner;
  asyncRunner: AsyncRunner;
}

// The one place where a command asks the remote before it looks. Everything it then shows or decides comes from the hub.
// `after`: it confirms an earlier look, so what it reads has to be newer than that. False: it isn't.
export async function bringUpToDate(projectDir: string, { runner, asyncRunner }: Runners = { runner: systemRunner, asyncRunner: systemAsyncRunner },
  { now, ...need }: Partial<Need> & { now?: () => number } = {}): Promise<boolean> {
  const upkeep = openUpkeep(projectDir, runner, asyncRunner, now);
  if (!upkeep.ok) return false;
  try {
    return await betweenWrites(() => upkeep.value.refresh({ every: EVERY_MS, pulls: PULLS_EVERY_MS, patience: PATIENCE_MS, ...need }));
  } finally {
    upkeep.value.close();
  }
}
