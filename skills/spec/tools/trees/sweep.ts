import type { Env } from "../core/env";
import { isOffLimits } from "../core/off-limits";
import { gitAt, stateDir } from "../core/git";
import { processHolder } from "../core/pid-file";
import type { Runner } from "../core/run";
import { bookkeeping } from "../hub/change";
import { inHub } from "../hub/open";
import { mayMissSessions, ownSessionId } from "../sessions/own";
import { backgroundPruneArgv, detachedSpawner, startBackgroundPrune, type Spawner } from "./prune-background";

const HOUR_MS = 60 * 60_000;
// No spec has this name.
export const EVERY_SPEC = "_every";

// Removes what is finished in any spec, in a process of its own: a session can't remove the folder it runs in, and a PR can
// be merged long after its last session. At most once an hour for a clone.
export function sweepFolders(projectDir: string, { runner, env }: { runner: Runner; env: Env }, spawner: Spawner = detachedSpawner, now = Date.now()): void {
  // That process is Claude's entry, and couldn't tell a Codex session it doesn't see.
  if (mayMissSessions(ownSessionId(env)) || isOffLimits(projectDir, runner)) return;
  const dir = stateDir(gitAt(projectDir, runner), "prune", EVERY_SPEC);
  if (!dir.ok) return;
  // Never given back, so it is the hour.
  const turn = inHub((hub) => bookkeeping.takeLease(hub, `sweep ${dir.value}`, processHolder(process.pid), now, HOUR_MS));
  if (turn.ok && turn.value) startBackgroundPrune(projectDir, dir.value, spawner, backgroundPruneArgv());
}
