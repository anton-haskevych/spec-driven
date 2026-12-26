import { join } from "node:path";
import { backgroundEnv } from "../core/background-env";
import { isOffLimits } from "../core/off-limits";
import { systemRunner, type Runner } from "../core/run";
import { bookkeeping } from "../hub/change";
import type { Lease } from "../hub/lease";
import type { Hub } from "../hub/open";
import { loadSettings } from "../playbook/settings";

const ENTRY = join(import.meta.dir, "upkeep-main.ts");
const HOUR_MS = 60 * 60_000;

function launch(root: string, project: string, lease: Lease) {
  if (process.env.NODE_ENV === "test") return;
  Bun.spawn([process.execPath, ENTRY, root, project, lease.name, String(lease.epoch)], {
    cwd: import.meta.dir, env: backgroundEnv(), detached: true, stdin: "ignore", stdout: "ignore", stderr: "ignore",
  }).unref();
}

export function upkeepSoon(hub: Hub, project: string, root: string, now: number, start = launch, runner: Runner = systemRunner) {
  if (isOffLimits(root, runner) || !loadSettings(root, runner).board.record) return;
  const turn = bookkeeping.takeLease(hub, "move plans " + project, crypto.randomUUID(), now, HOUR_MS);
  if (!turn.ok || !turn.value) return;
  try {
    start(root, project, turn.value);
  } catch {
    bookkeeping.giveBackLease(hub, turn.value);
  }
}
