import { prerequisiteRefs } from "../core/phase-edges";
import { parseRef, phasesInRef } from "../core/phase-ref";
import type { SpecNode } from "../graph/nodes";
import type { SpecState } from "../core/spec-state";
import type { SpecLayout } from "../pr/groups";
import type { HeldClaim } from "../claims/rules";
import type { ClaimSample } from "../board/inputs";
import type { PrRow } from "../pr/checks/rollup";
import type { PlanSource } from "../plan/read-plans";
import { boardSpecOffered, inScope, type CrewScope, type CrewTerms } from "./scope";
import type { Facts } from "./wait-state";

export interface DecisionInputs {
  nodes?: ReadonlyMap<string, SpecNode>;
  states: ReadonlyMap<string, SpecState>;
  ready: readonly { spec: string }[];
  layouts: ReadonlyMap<string, SpecLayout>;
  claims: readonly HeldClaim[];
  claimSample?: ClaimSample;
  plans?: PlanSource;
  prs?: readonly PrRow[];
  prFailure?: string;
}

export interface WatchScope {
  specs: Set<string>;
  producers: Map<string, Set<string>>;
  excluded: Set<string>;
  boardRunner?: string;
}

// What a crew has to hear about: its own specs, those its workers are on, and what these need.
export function decisionScope(run: CrewTerms, assigned: Iterable<string>, world: DecisionInputs, scope: CrewScope): WatchScope {
  const specs = new Set(run.spec ? [run.spec] : assigned);
  const excluded = new Set("overseen" in scope ? scope.overseen : []);
  if (!run.spec && run.runner) {
    const candidates = new Set([...world.states.keys(), ...world.ready.map(row => row.spec), ...run.unanswered.map(q => q.spec)]);
    for (const name of candidates) {
      const node = world.nodes?.get(name);
      if (inScope(name, scope) && (!node || boardSpecOffered(node, run.runner))) specs.add(name);
    }
  }
  const producers = new Map<string, Set<string>>();
  function include(name: string, phases?: string) {
    if (specs.has(name)) return;
    const ids = world.nodes?.get(name)?.phases.map(p => p.id) ?? [];
    const selected = producers.get(name) ?? new Set();
    for (const id of phases ? phasesInRef(phases, ids) : ["*"]) selected.add(id);
    producers.set(name, selected);
  }
  for (const name of specs) {
    for (const relation of world.nodes?.get(name)?.relations ?? []) {
      if (relation.type === "needs") include(relation.target, relation.phases);
    }
    for (const phase of world.states.get(name)?.phases ?? []) {
      if (phase.done) continue;
      for (const ref of prerequisiteRefs(phase.edges)) {
        const { target, phases } = parseRef(ref.replace(/^phase\s+/i, ""));
        if (phases || world.nodes?.has(target)) include(target, phases);
      }
    }
  }
  return { specs, producers, excluded, boardRunner: run.spec ? undefined : run.runner };
}

export function saveScope(saved: Facts, scope: WatchScope) {
  for (const name of scope.specs) saved.set("watch " + name, "1");
  for (const name of scope.excluded) saved.set("exclude " + name, "1");
  for (const [name, ids] of scope.producers) saved.set("producer " + name, [...ids].join(" "));
}

export function restoredScope(run: CrewTerms, assigned: Iterable<string>, saved: Facts): WatchScope {
  const specs = new Set(run.spec ? [run.spec] : assigned);
  const producers = new Map<string, Set<string>>();
  const excluded = new Set<string>();
  for (const [key, value] of saved) {
    if (key.startsWith("watch ")) specs.add(key.slice(6));
    if (key.startsWith("exclude ")) excluded.add(key.slice(8));
    if (key.startsWith("producer ")) producers.set(key.slice(9), new Set(value.split(" ")));
  }
  return { specs, producers, excluded, boardRunner: run.spec ? undefined : run.runner };
}
