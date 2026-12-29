import { homedir } from "node:os";
import { join } from "node:path";
import type { CrewDeps } from "../../crew/deps";
import { heldDestination, interruptedLaunch, latestOnPhase, type CloudDestination } from "../../crew/rules/cloud-destination";
import { cloudKey, type Worker } from "../../crew/rules/crews";
import type { CrewLaunchRequest } from "./launch-request";
import type { RuntimeId } from "../../runtime/sessions";

export function requestedDestination(request: CrewLaunchRequest, deps: CrewDeps, history: readonly Worker[]) {
  if (!request.cloud) return;
  const last = history.at(-1);
  const held = last && interruptedLaunch(last) ? last : heldDestination(history);
  const profile = held?.cloud?.profile ?? held?.closing?.declined;
  const prior = latestOnPhase(history)?.moveToCloud;
  const saved = held && profile ? { host: held.host, home: profile.home }
    : prior && (prior.destination ?? destination("claude", deps));
  return saved && (!request.explicitProvider || saved.host === request.cloud) ? saved : destination(request.cloud, deps);
}

export function destination(host: RuntimeId, deps: CrewDeps): CloudDestination {
  switch (host) {
    case "claude": return { host, home: deps.claudeHome };
    case "codex": return { host, home: deps.env.CODEX_HOME || join(homedir(), ".codex") };
  }
}

export function unavailable(host: RuntimeId, deps: CrewDeps) {
  const native = deps.hosts[cloudKey(host)];
  return native ? native.unavailable : `The ${host} cloud host is missing. Nothing was sent.`;
}
