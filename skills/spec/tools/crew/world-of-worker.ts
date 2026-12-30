import { existsSync } from "node:fs";
import { resolveSpec } from "../core/spec-folders";
import type { LandedWorld } from "./read-landed-work";

// A phase whose spec is not on the board is read from the worker's own folder, where its boxes were ticked.
export function worldOf(world: LandedWorld, spec: string, cwd: string | undefined): LandedWorld {
  if (!world.plans || world.plans.joined(spec) || !cwd || !existsSync(cwd)) return world;
  const folder = resolveSpec(cwd, spec);
  return typeof folder === "string" ? world : { ...world, states: new Map(world.states).set(spec, world.plans.state(folder)) };
}
