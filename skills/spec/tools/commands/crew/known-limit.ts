import { processHolder } from "../../core/pid-file";
import type { CrewDeps } from "../../crew/deps";
import { bookkeeping } from "../../hub/change";
import type { Hub } from "../../hub/open";
import { askForUsage, weeklyLimit, weeklyLimitLine } from "../../runtime/claude/weekly-limit";

const HOUR_MS = 60 * 60_000;
// One process asks for all of them, and one that got no answer isn't followed by the next at once.
const ASKED_EVERY_MS = 10 * 60_000;

type Deps = Pick<CrewDeps, "claudeHome" | "now" | "asyncRunner">;

// Claude's own value can be a day old. It takes some seconds to ask for a new one, so only whoever is about to send somebody
// to the cloud does.
export async function renewLimit(hub: Hub, { claudeHome, now, asyncRunner }: Deps): Promise<void> {
  const at = now().getTime(), known = weeklyLimit(claudeHome, at);
  if (known && at - known.readAt < HOUR_MS) return;
  const turn = bookkeeping.takeLease(hub, `weekly limit of ${claudeHome}`, processHolder(process.pid), at, ASKED_EVERY_MS);
  if (turn.ok && turn.value) await askForUsage(asyncRunner.run, claudeHome);
}

export function limitLine({ claudeHome, now }: Pick<Deps, "claudeHome" | "now">): string {
  const at = now().getTime();
  return weeklyLimitLine(weeklyLimit(claudeHome, at), at);
}
