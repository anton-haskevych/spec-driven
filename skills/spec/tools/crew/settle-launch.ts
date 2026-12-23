import { existsSync } from "node:fs";
import { changeIfUnchanged } from "../claims/atomic-file";
import { gitAt } from "../core/git";
import { resolveSpec } from "../core/spec-folders";
import { parseLaunchTitle, type LaunchTitle } from "../launch/title";
import type { PrRow } from "../pr/checks/rollup";
import type { Liveness } from "../runtime/liveness";
import type { HostReading } from "../runtime/worker-host";
import { EditInProgress } from "../workspaces/edit-marker";
import { workerHead, doneTaskIds } from "./build-launch-released";
import { delivered } from "./completion";
import type { CrewDeps, RunFileStore } from "./deps";
import type { LandedWork } from "./landed-work";
import type { ReleasedLaunch } from "./launch-released";
import { lastLaunch, phaseLanded, sharesLane, type LandedWorld } from "./read-landed-work";
import { releaseWorker } from "./release-worker";
import { reservationOf, type ReservedWorker } from "./reservations-document";
import { beginRetirement, finishRetirement, type Retirement } from "./retirement";
import type { LaunchedEntry } from "./run-state";
import type { CodexReading } from "./worker-facts";

// One launch of a run. Without `worker` only its row is left.
export interface RunLaunch {
  entry: LaunchedEntry;
  worker?: ReservedWorker;
  liveness: Liveness;
  reading: HostReading;
  // Somebody wrote to it before it claimed its phase. That is a person's choice, so the phase is not restarted by itself.
  toldToStop?: boolean;
}

export type Decision = { kind: "leave" } | { kind: "close"; again: boolean };

// The whole policy: only an ended worker is closed, and whether its work landed decides what happens to the phase.
export function settlementOf(liveness: Liveness, landed: LandedWork, toldToStop = false): Decision {
  if (liveness.kind !== "ended") return { kind: "leave" };
  return { kind: "close", again: landed.kind === "unfinished" && !toldToStop };
}

export interface SettleWorld extends LandedWorld {
  prs?: readonly PrRow[];
}

export interface SettleContext {
  store: RunFileStore;
  deps: CrewDeps;
  world: SettleWorld;
  root: string;
  codex: readonly CodexReading[];
  released: readonly ReleasedLaunch[];
  at: string;
  control(text: string): boolean;
}

export type Settled =
  | { kind: "settled"; landed: LandedWork; again: boolean; stoodDown: boolean; releasedClaim: boolean }
  | { kind: "waiting"; reason: string }
  | { kind: "stop"; reason: string }
  | { kind: "edit"; edit: EditInProgress };

// A phase whose spec is not on the board is read from the worker's own folder, where its boxes were ticked.
function worldOf(world: SettleWorld, spec: string, cwd: string | undefined): LandedWorld {
  if (!world.plans || world.plans.joined(spec) || !cwd || !existsSync(cwd)) return world;
  const folder = resolveSpec(cwd, spec);
  return typeof folder === "string" ? world : { ...world, states: new Map(world.states).set(spec, world.plans.state(folder)) };
}

// A babysitter's work is its PR. Offering it again is the PR moment's job.
function sitterLanded(world: SettleWorld, { spec, group = "" }: LaunchTitle): LandedWork {
  const plans = world.plans?.published ?? world.plans;
  const pr = plans?.prs(spec)?.find(doc => doc.group.toLowerCase() === group.toLowerCase());
  if (!pr) return { kind: "unknown", reason: "the board has no PR for group " + group };
  return delivered(pr, world.prs ?? [], plans?.joined(spec)?.spec.ship) ? { kind: "landed" } : { kind: "unfinished", missing: "tasks" };
}

function launchLanded(ctx: Pick<SettleContext, "deps" | "world" | "root" | "released">, title: LaunchTitle, { worker }: RunLaunch, endHead: string | undefined): LandedWork {
  if (title.sub === "babysit") return sitterLanded(ctx.world, title);
  const work = { spec: title.spec, phase: title.phase ?? "" };
  const closed = worker ? { ...(endHead && { endHead }) } : lastLaunch(ctx.world, work, { released: ctx.released, listed: [work] }, gitAt(ctx.root, ctx.deps.runner));
  return phaseLanded(worldOf(ctx.world, title.spec, worker && reservationOf(worker).cwd), work, closed, ctx.root, ctx.deps.runner);
}

type Judged = { landed: LandedWork; again: boolean; stoodDown: boolean; title: LaunchTitle; endHead?: string };

// What the next pass would do with this launch, or why it waits.
export function judgeLaunch(ctx: Pick<SettleContext, "deps" | "world" | "root" | "released">, launch: RunLaunch): Judged | string {
  const { entry, worker, liveness } = launch;
  const title = parseLaunchTitle(entry.title);
  if (!title) return "its title names no phase or PR group";
  const head = worker ? workerHead(ctx.root, ctx.deps.runner, reservationOf(worker)) : undefined;
  if (head && !head.ok) return "the commit in its folder cannot be read (" + head.reason + ")";
  const landed = launchLanded(ctx, title, launch, head?.value);
  const decision = settlementOf(liveness, landed, launch.toldToStop);
  if (decision.kind === "leave") return "its worker has not ended";
  // The row is the only trace of a launch nobody can account for. Without it the phase would read as landed.
  if (!worker && landed.kind === "unknown" && title.phase && sharesLane(ctx.world, { spec: title.spec, phase: title.phase })) return landed.reason;
  const stoodDown = !!launch.toldToStop && title.sub === "execute" && landed.kind === "unfinished";
  return { landed, title, stoodDown, again: decision.again && title.sub === "execute", ...(head?.value && { endHead: head.value }) };
}

// Closes one ended launch: its claim, the fact that it was closed, its reservation, then its row. The journal is
// written first, so a stop after any step is finished by the next pass.
export async function settleLaunch(ctx: SettleContext, launch: RunLaunch): Promise<Settled> {
  const { store, deps, root, at } = ctx;
  const { entry, worker } = launch;
  const waiting = (reason: string) => ({ kind: "waiting", reason } as const);
  const judged = judgeLaunch(ctx, launch);
  if (typeof judged === "string") return waiting(judged);
  const { landed, again, stoodDown, title, endHead } = judged;
  const outcome: Retirement = { entry, repeat: again,
    log: at + " " + entry.title + " settled · " + (landed.kind === "landed" ? "work landed" : again ? "offered again" : stoodDown ? "told to stop, not offered again" : "work not confirmed") + " · stopped " + entry.id,
    ...(stoodDown && worker && { stoodDown: reservationOf(worker).cwd }),
    ...(landed.kind === "landed" && { publication: { head: endHead ?? "" } }) };
  let releasedClaim = false;
  if (worker) {
    const text = store.read();
    if (!text || !ctx.control(text)) return { kind: "stop", reason: "this session no longer controls the run" };
    const journal = beginRetirement(text, worker, outcome);
    if (!changeIfUnchanged(store.path, text, journal)) return { kind: "stop", reason: "the run file changed" };
    const folder = title.sub === "execute" && ctx.world.plans ? reservationOf(worker) : undefined;
    const doneTasks = folder && doneTaskIds(ctx.world.plans!, existsSync(folder.cwd) ? folder.cwd : root, folder.target);
    const released = await releaseWorker(store, deps, journal, { worker, at: entry.at, codex: ctx.codex, endHead, doneTasks, control: ctx.control });
    if (released instanceof EditInProgress || !released.ok) {
      if (!changeIfUnchanged(store.path, journal, text)) return { kind: "stop", reason: "the run file changed" };
      return released instanceof EditInProgress ? { kind: "edit", edit: released } : waiting(released.reason);
    }
    releasedClaim = released.value.claim === "released";
  }
  if (!finish(ctx, outcome)) return { kind: "stop", reason: "the run file could not be saved. The next tick finishes it" };
  return { kind: "settled", landed, again, stoodDown, releasedClaim };
}

function finish({ store, control }: SettleContext, outcome: Retirement): boolean {
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = store.read();
    if (text && control(text) && changeIfUnchanged(store.path, text, finishRetirement(text, outcome))) return true;
  }
  return false;
}
