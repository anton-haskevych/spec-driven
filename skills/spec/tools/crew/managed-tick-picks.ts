import { isOffered, UNKNOWN } from "../core/people";
import { samePhase } from "../core/phase-title";
import type { Result } from "../core/result";
import { parseRef, phasesInRef } from "../graph/relations";
import { parseLaunchTitle } from "../launch/title";
import { DEFAULT_PR_GROUP } from "../plan/docs/pr-doc";
import type { QuestionRow } from "../questions/list";
import { aboutOf } from "../questions/question-doc";
import { machineFree } from "./machine";
import { pickRows, workKey, type PickInputs } from "./pick";
import type { ReservationRequest, RunCapacity } from "./reservations";
import { targetKey } from "./reservations-document";
import type { RunFile } from "./run-state";
import { boardScope, inScope, isRunOpen, type CrewScope } from "./scope";
import type { WorkerReservation } from "./worker-ownership";

type Target = ReservationRequest["target"];

export interface ManagedOffer {
  request: ReservationRequest;
  owner: string | null;
  hold: boolean;
}

export interface ManagedTickWorld extends Pick<PickInputs, "states" | "layouts" | "ready"> {
  run: RunFile;
  otherRuns: readonly RunFile[];
  authorizedOffers: readonly ManagedOffer[];
  questions: readonly QuestionRow[];
  held: readonly Target[];
  reviews?: readonly {
    spec: string; group: string; number: number; head: string;
    reason: "hold-for-review" | "review-required" | "changes-requested";
  }[];
  noLaunch?: boolean;
}

function legacyTargets(run: RunFile): Target[] | undefined {
  const targets: Target[] = [];
  for (const { title } of run.launched) {
    const parsed = parseLaunchTitle(title);
    if (parsed?.sub === "execute" && parsed.phase) targets.push({ kind: "execute", spec: parsed.spec, id: parsed.phase });
    else if (parsed?.sub === "babysit" && parsed.group) targets.push({ kind: "babysit", spec: parsed.spec, id: parsed.group });
    else return;
  }
  return targets;
}

function phasePrs(world: ManagedTickWorld, spec: string, id: string): string[] {
  const phase = world.states.get(spec)?.phases.find(p => samePhase(p.id, id));
  if (!phase) return [];
  const groups = [phase.edges.pr ?? DEFAULT_PR_GROUP];
  if (world.layouts.get(spec)?.finalPr?.phases.some(p => samePhase(p.id, id))) groups.push(DEFAULT_PR_GROUP);
  return groups.map(group => targetKey({ kind: "babysit", spec, id: group }));
}

export function parkedPhases(world: Pick<ManagedTickWorld, "run" | "questions" | "states">) {
  const parked = new Set<string>();
  const key = (spec: string, id: string) => targetKey({ kind: "execute", spec, id });
  for (const { spec, phase } of world.run.unanswered) parked.add(key(spec, phase));
  for (const question of world.questions) {
    const about = aboutOf(question.about);
    if (!question.answer && about?.spec === question.spec) parked.add(key(about.spec, about.phase));
  }
  if (!parked.size) return parked;
  const blocked = (spec: string, raw: string) => {
    const ref = raw.replace(/^phase\s+/i, "").trim();
    const { target, phases } = ref.includes("#") || world.states.has(ref) ? parseRef(ref) : { target: spec, phases: ref };
    const ids = world.states.get(target)?.phases.map(p => p.id) ?? [];
    return (phases ? phasesInRef(phases, ids) : ids).some(id => parked.has(key(target, id)));
  };
  let previous: number;
  do {
    previous = parked.size;
    for (const [spec, state] of world.states) {
      for (const { id, edges } of state.phases) {
        if ([...edges.needs, ...edges.needsDeployed].some(ref => blocked(spec, ref))) parked.add(key(spec, id));
      }
    }
  } while (previous !== parked.size);
  return parked;
}

export function managedPicks(
  world: ManagedTickWorld, capacity: RunCapacity, reserved: readonly WorkerReservation[], machine: string,
): Result<ManagedOffer[]> {
  const { run, otherRuns, layouts, states } = world;
  if (world.noLaunch || run.state !== "running") return { ok: true, value: [] };
  const me = run.runner;
  if (!me?.trim() || me === UNKNOWN) return { ok: false, reason: "missing crew runner" };
  const scope = run.spec === undefined ? boardScope(otherRuns.filter(isRunOpen), layouts) : { spec: run.spec };
  const legacy = legacyTargets(run);
  if (!legacy) return { ok: false, reason: "unrecognized legacy worker" };
  const holds = heldTargets(world, reserved, legacy);
  if (!holds.ok) return holds;
  const active = reserved.filter(r => r.run === capacity.run);
  const slots = (kind: Target["kind"], cap: "workers" | "babysitters"): number => {
    const remaining = run.caps[cap] - legacy.filter(t => t.kind === kind).length;
    const limit = Math.min(remaining, capacity.capsAfterUnreservedWork[cap]);
    if (!Number.isSafeInteger(limit)) return 0;
    return Math.max(0, limit - active.filter(r => r.target.kind === kind).length);
  };

  const occupied = occupiedWork(world, scope, holds.value);
  const { busy, launched } = occupied;
  const offered = availableOffers(world, reserved, occupied, me);
  const ready = world.ready.filter(row => {
    const { spec, phase } = row;
    if (!phase || !row.safe || row.stale !== undefined || !layouts.has(spec)) return false;
    const current = states.get(spec)?.phases.find(p => p.id === phase);
    return current && !current.done && offered.has(targetKey({ kind: "execute", spec, id: phase }));
  });
  const local = reserved.filter(r => r.machine === machine && r.target.kind === "execute");
  const picks = pickRows({
    ready, states, layouts, busy, awaited: launched.map(work => ({ ...work, reason: "its worker is not closed out yet" })), unanswered: run.unanswered, me,
    slots: Math.min(slots("execute", "workers"), machineFree(capacity.otherMachineWorkers + local.length)),
  });
  const selected: ManagedOffer[] = [];
  for (const { spec, phase } of picks) {
    const offer = offered.get(targetKey({ kind: "execute", spec, id: phase }));
    if (offer && offer.request.target.id === phase) selected.push(offer);
  }
  let sitters = slots("babysit", "babysitters");
  for (const offer of offered.values()) {
    if (!sitters) break;
    if (offer.request.target.kind === "babysit") {
      selected.push(offer);
      sitters--;
    }
  }
  return { ok: true, value: selected };
}

function occupiedWork(world: ManagedTickWorld, scope: CrewScope, held: Target[]) {
  const { states, layouts, run } = world;
  const blocked = new Set(held.map(targetKey));
  const parked = parkedPhases(world);
  const busyPrs = new Set<string>();
  for (const question of world.questions) {
    const about = aboutOf(question.about);
    if (!question.answer && about?.spec === question.spec)
      for (const key of phasePrs(world, about.spec, about.phase)) busyPrs.add(key);
  }
  for (const { spec, phase } of run.unanswered) {
    for (const key of phasePrs(world, spec, phase)) busyPrs.add(key);
  }
  const launched = [];
  const unresolved = new Set<string>();
  for (const { kind, spec, id } of held) {
    if (kind !== "execute" || !inScope(spec, scope)) continue;
    const phase = states.get(spec)?.phases.find(p => samePhase(p.id, id));
    if (!phase) unresolved.add(spec);
    else {
      launched.push({ spec, phase: phase.id });
      for (const key of phasePrs(world, spec, phase.id)) busyPrs.add(key);
    }
  }
  const busy = new Set(launched.map(work => workKey(work, states, layouts)));
  return { busy, launched, scope, blocked, parked, busyPrs, unresolved };
}

function availableOffers(world: ManagedTickWorld, reserved: readonly WorkerReservation[],
  occupied: ReturnType<typeof occupiedWork>, me: string) {
  const { scope, blocked, parked, busyPrs, unresolved } = occupied;
  const offered = new Map<string, ManagedOffer>();
  const seen = new Set<string>();
  for (const offer of world.authorizedOffers) {
    const { request: { target, cwd }, owner, hold } = offer;
    const key = targetKey(target);
    if (seen.has(key)) {
      offered.delete(key);
      continue;
    }
    seen.add(key);
    if (!inScope(target.spec, scope) || blocked.has(key) || parked.has(key) || busyPrs.has(key) || unresolved.has(target.spec)
      || reserved.some(r => r.cwd === cwd) || typeof hold !== "boolean"
      || (owner !== null && (!owner || !isOffered(owner, me)))) continue;
    if (target.kind === "execute" && phasePrs(world, target.spec, target.id).some(pr => blocked.has(pr))) continue;
    offered.set(key, offer);
  }
  return offered;
}

function heldTargets(world: ManagedTickWorld, reserved: readonly WorkerReservation[], legacy: Target[]): Result<Target[]> {
  const held = [...world.held, ...legacy, ...reserved.map(r => r.target)];
  for (const question of world.questions) {
    if (question.kind !== "gate" || question.answer !== undefined) continue;
    const about = aboutOf(question.about);
    if (!about?.task || about.spec !== question.spec) return { ok: false, reason: "unverified gate target" };
    held.push({ kind: "execute", spec: about.spec, id: about.phase });
  }
  for (const other of world.otherRuns) {
    const targets = legacyTargets(other);
    if (!targets) return { ok: false, reason: "unrecognized legacy worker" };
    held.push(...targets);
  }
  return { ok: true, value: held };
}
