import { isDeepStrictEqual } from "node:util";
import { readPlansAt } from "../../plan/read-plans";
import { changeIfUnchanged } from "../../claims/atomic-file";
import { EditInProgress } from "../../workspaces/edit-marker";
import type { ProposedClose } from "./tick-close";
import { releaseBackground, runIdentity } from "../../crew/background-admission";
import { doneTaskIds } from "../../crew/build-launch-released";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import { reservationOf, type ReservedWorker } from "../../crew/reservations-document";
import { beginRetirement, finishRetirement, interruptedRetirement, type Retirement } from "../../crew/retirement";
import { endedJob, type Agent } from "../../sessions/agents";
import { phaseProgress } from "../../crew/worker-progress";
import { specLayout } from "../../pr/groups";
import { resolveSpec } from "../../core/spec-folders";
import type { WorkerReservation } from "../../crew/worker-ownership";
import type { TickWorld, TickPorts } from "./tick";

interface Context {
  store: RunFileStore;
  deps: CrewDeps;
  agents: Agent[];
  ports: TickPorts;
  world: TickWorld;
}

export function recoverRetirement(store: RunFileStore, deps: CrewDeps, text: string) {
  if (!deps.machine?.automatic) return text;
  const next = interruptedRetirement(text, runIdentity(store, text, deps.machine.host));
  if (next === text || (next && changeIfUnchanged(store.path, text, next))) return next;
}

function stillDelivered(ctx: Context, { entry, publication }: Retirement, row: ReservedWorker) {
  const r = reservationOf(row);
  const { target: { spec, id, kind } } = r;
  const cwd = publication?.pruned ? ctx.world.prune?.root : r.cwd;
  if (!cwd) return false;
  if (kind !== "execute") {
    if (!publication?.mergedPr) return true;
    const plans = readPlansAt(cwd, ctx.deps, ctx.deps.now());
    const fresh = ctx.ports.closeOut(entry, ctx.agents, { ...ctx.world, plans, verified: new Map([[entry.id, row]]) });
    return fresh?.kind === "ok" && isDeepStrictEqual(fresh.publication, publication);
  }
  if (!reservationOf(row).checkout) return ctx.ports.closeOut(entry, ctx.agents, ctx.world)?.kind === "ok";
  const folder = resolveSpec(cwd, spec);
  if (typeof folder === "string" || !ctx.world.plans) return false;
  const plans = readPlansAt(cwd, ctx.deps, ctx.deps.now());
  if (phaseProgress(plans, spec, id) !== phaseProgress(ctx.world.plans, spec, id)) return false;
  const layout = specLayout(plans.state(folder), plans.joined(spec)?.spec.specBranch);
  const world = { ...ctx.world, plans, layouts: new Map([[spec, layout]]), verified: new Map([[entry.id, row]]) };
  const fresh = ctx.ports.closeOut(entry, ctx.agents, world);
  return fresh?.kind === "ok" && isDeepStrictEqual(fresh.publication, publication);
}

function finishedTasks({ world }: Context, { publication }: Retirement, { cwd, target }: WorkerReservation) {
  const folder = publication?.pruned ? world.prune?.root : cwd;
  return world.plans && folder ? doneTaskIds(world.plans, folder, target) : undefined;
}

async function retire(ctx: Context, text: string, outcome: Retirement, expected?: ReservedWorker) {
  const { store, deps, agents, ports } = ctx;
  const { entry } = outcome;
  const intent = expected ? beginRetirement(text, expected, outcome) : text;
  if (expected && !changeIfUnchanged(store.path, text, intent)) return runChanged;
  const recheck = expected && (() => stillDelivered(ctx, outcome, expected));
  const doneTasks = expected && finishedTasks(ctx, outcome, reservationOf(expected));
  const release = await releaseBackground(store, deps, intent, { entry, agents, expected, recheck, publication: outcome.publication, doneTasks });
  if (release instanceof EditInProgress) {
    if (intent === text || changeIfUnchanged(store.path, intent, text)) return release;
    return runChanged;
  }
  if (!release.ok) return { ok: false, reason: entry.title + ": " + release.reason } as const;
  const previous = agents.find(a => a.id === entry.id);
  if (!deps.machine?.automatic) ports.stop(entry.id);
  else if (previous && !entry.id.startsWith("codex-")) {
    const fresh = ports.agents();
    if (fresh.ok && fresh.value.some(a => a.id === entry.id && a.name === entry.title && a.cwd === previous.cwd
      && a.sessionId === previous.sessionId && endedJob(a))) ports.stop(entry.id);
  }
  const next = finishRetirement(intent, outcome);
  return changeIfUnchanged(store.path, intent, next) ? { ok: true, value: next } as const : runChanged;
}

const runChanged = { ok: false, reason: "the run file changed" } as const;

interface Changes {
  original: string;
  updated: string;
  outcomes: ProposedClose[];
  verified: ReadonlyMap<string, ReservedWorker>;
}

export async function saveRetirements(ctx: Context, { original, updated, outcomes, verified }: Changes) {
  if (original === updated ? ctx.store.read() !== original : !changeIfUnchanged(ctx.store.path, original, updated)) return runChanged;
  let text = updated;
  const edits = new Map<string, string>();
  const completed: ProposedClose[] = [];
  for (const proposal of outcomes) {
    const { outcome } = proposal;
    const saved = await retire(ctx, text, outcome, verified.get(outcome.entry.id));
    if (saved instanceof EditInProgress) edits.set(saved.name, saved.fingerprint);
    else if (!saved.ok) return saved;
    else {
      completed.push(proposal);
      text = saved.value;
    }
  }
  return { ok: true, value: { text, edits, completed } } as const;
}
