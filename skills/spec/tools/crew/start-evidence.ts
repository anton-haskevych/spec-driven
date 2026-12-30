import type { SpecState } from "../core/spec-state";
import { ownerOf } from "../core/people";
import type { SpecNode } from "../graph/nodes";
import type { PlanSource } from "../plan/read-plans";
import { phaseWork } from "../core/work-kind";
import { requirements } from "../ready/refs";
import { phaseProgress } from "./worker-progress";

interface World {
  states: ReadonlyMap<string, SpecState>;
  nodes?: ReadonlyMap<string, SpecNode>;
  plans?: PlanSource;
}

export function startFacts(world: World, { spec, phase }: { spec: string; phase: string }) {
  const { nodes } = world;
  const state = world.states.get(spec);
  const target = state?.phases.find(p => p.id === phase);
  const node = nodes?.get(spec);
  if (!nodes || !state || !target || !node) return;
  const plans = world.plans?.published ?? world.plans;
  const producers = requirements(state, target, nodes).flatMap(({ resolution }) => {
    if (resolution.kind !== "ok") return [];
    return resolution.phases.map(({ spec, id, until, met, code }) => {
      const producer = id && plans?.joined(spec)?.phases.find(p => p.id === id);
      const merges = until === "merged" && code && producer ? producer.merges?.map(m => m.mergedSha) ?? [] : undefined;
      const deployed = until === "deployed" && producer ? producer.deployed : undefined;
      return { spec, id, until, met, merges, deployed };
    });
  });
  const progress = plans && phaseProgress(plans, spec, phase);
  return { owner: ownerOf(node.meta), base: node.specBranch, work: phaseWork(target), edges: target.edges, progress, producers };
}

export type StartFacts = NonNullable<ReturnType<typeof startFacts>>;
