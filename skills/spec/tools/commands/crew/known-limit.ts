import { processHolder } from "../../core/pid-file";
import type { CrewDeps } from "../../crew/deps";
import { cloudKey, type Worker } from "../../crew/rules/crews";
import { bookkeeping } from "../../hub/change";
import type { Hub } from "../../hub/open";

const HOUR_MS = 60 * 60_000;
// One process asks for all of them, and one that got no answer isn't followed by the next at once.
const ASKED_EVERY_MS = 10 * 60_000;

type Deps = Pick<CrewDeps, "claudeHome" | "now" | "asyncRunner" | "hosts">;

// Claude's own value can be a day old. It takes some seconds to ask for a new one, so only whoever is about to send somebody
// to the cloud does.
export async function renewLimit(hub: Hub, { claudeHome, now, asyncRunner, hosts }: Deps, provider: Worker["host"] = "claude", home = claudeHome): Promise<void> {
  const { usage } = hosts[cloudKey(provider)];
  if (!usage.refresh) return;
  const at = now().getTime(), known = usage.read(home, at);
  if (known && at - known.readAt < HOUR_MS) return;
  const turn = bookkeeping.takeLease(hub, `weekly limit of ${provider} ${home}`, processHolder(process.pid), at, ASKED_EVERY_MS);
  if (turn.ok && turn.value) await usage.refresh(asyncRunner.run, home);
}

export function limitLine({ claudeHome, now, hosts }: Pick<Deps, "claudeHome" | "now" | "hosts">, provider: Worker["host"] = "claude", home = claudeHome): string {
  const at = now().getTime();
  const { usage } = hosts[cloudKey(provider)];
  return usage.line(usage.read(home, at), at);
}
