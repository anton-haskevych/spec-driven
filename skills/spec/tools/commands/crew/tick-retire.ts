import { rememberTick } from "../../crew/wait-project";
import type { PlanSource } from "../../plan/read-plans";
import type { LaunchedEntry } from "../../crew/run-state";
import { changeIfUnchanged } from "../../claims/atomic-file";
import { releaseBackground, runIdentity } from "../../crew/background-admission";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import type { ReservedWorker } from "../../crew/reservations-document";
import { beginRetirement, finishRetirement, interruptedRetirement, type Retirement } from "../../crew/retirement";
import type { Agent } from "../../sessions/agents";
import type { TickPorts } from "./tick";

interface Context {
  store: RunFileStore;
  deps: CrewDeps;
  agents: Agent[];
  ports: TickPorts;
}

export function recoverRetirement(store: RunFileStore, deps: CrewDeps, text: string) {
  if (!deps.machine?.automatic) return text;
  const next = interruptedRetirement(text, runIdentity(store, text, deps.machine.host));
  if (next === text || (next && changeIfUnchanged(store.path, text, next))) return next;
}

async function retire(ctx: Context, text: string, outcome: Retirement, expected?: ReservedWorker) {
  const { store, deps, agents, ports } = ctx;
  const { entry } = outcome;
  const intent = expected ? beginRetirement(text, expected, outcome) : text;
  if (expected && !changeIfUnchanged(store.path, text, intent)) return;
  if (!await releaseBackground(store, deps, intent, { entry, agents, expected })) return;
  const previous = agents.find(a => a.id === entry.id);
  if (!deps.machine?.automatic) ports.stop(entry.id);
  else if (previous && !entry.id.startsWith("codex-")) {
    const fresh = ports.agents();
    if (fresh.ok && fresh.value.some(a => a.id === entry.id && a.name === entry.title && a.cwd === previous.cwd
      && a.sessionId === previous.sessionId && (a.state === "done" || a.state === "stopped"))) ports.stop(entry.id);
  }
  const next = finishRetirement(intent, outcome);
  if (changeIfUnchanged(store.path, intent, next)) return next;
}

interface Changes {
  original: string;
  updated: string;
  outcomes: Retirement[];
  verified: ReadonlyMap<string, ReservedWorker>;
  observation?: { plans?: PlanSource; recovered: readonly LaunchedEntry[]; warnings: string[] };
}

export async function saveRetirements(ctx: Context, { original, updated, outcomes, verified, observation }: Changes) {
  if (observation && !outcomes.length) updated = observed(ctx, updated, observation);
  if (!changeIfUnchanged(ctx.store.path, original, updated)) return;
  let text = updated;
  for (const outcome of outcomes) {
    const saved = await retire(ctx, text, outcome, verified.get(outcome.entry.id));
    if (!saved) return;
    text = saved;
  }
  if (!observation || !outcomes.length) return text;
  // Failed retirement must leave its receipt actionable, even across a process restart.
  const saved = observed(ctx, text, observation);
  if (saved === text || changeIfUnchanged(ctx.store.path, text, saved)) return saved;
}

function observed(ctx: Context, text: string, { plans, recovered, warnings }: NonNullable<Changes["observation"]>) {
  try {
    return rememberTick(ctx.store, ctx.deps, text, ctx.agents, plans, recovered);
  } catch (error) {
    warnings.push("Observation unavailable · " + (error instanceof Error ? error.message : "crew state"));
    return text;
  }
}
