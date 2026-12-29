import type { CrewDeps } from "../../crew/deps";
import { readReleaseSituation } from "../../crew/read-release-situation";
import { releaseStep } from "../../crew/rules/release-step";
import type { ReleaseRequest } from "../../plan/docs/release-doc";
import { readySet } from "../../ready/ready-set";
import { advanceRelease, type Advanced } from "./advance-release";
import type { ReleasingCrew } from "./releasing-crew";
import type { TickWorld } from "./tick-world";

const STILL: Advanced = { done: [], forYou: [], needsRefresh: false };

export function releaseIn(world: Pick<TickWorld, "plans">, spec: string | undefined): ReleaseRequest | undefined {
  return spec === undefined ? undefined : (world.plans?.published ?? world.plans)?.joined(spec)?.spec.release;
}

interface ReleaseTurn {
  root: string;
  spec: string | undefined;
  crew(): ReleasingCrew;
  deps: CrewDeps;
  world: TickWorld;
  running: boolean;
  // Not the overseer's own tick.
  background: boolean;
}

// A tick's part in a requested release, before it fills slots. A background pass looks and writes nothing: a line for
// the overseer wakes it for a tick of its own.
export async function releaseTurn({ root, spec, crew, deps, world, running, background }: ReleaseTurn): Promise<Advanced> {
  if (spec === undefined || !releaseIn(world, spec)) return STILL;
  if (!running) return { ...STILL, done: [`Release of ${spec} · held while this run is paused. It goes on after crew resume.`] };
  const stuck = cannotStart(world, spec);
  if (!background) return advanceRelease({ root, spec, crew, deps, stuck });
  const read = await readReleaseSituation(root, spec, deps, { sentFor: crew().sentFor, stuck });
  const waits = !read.ok || !read.value || releaseStep(read.value.situation).kind === "wait";
  return waits ? STILL : { ...STILL, forYou: [`Release of ${spec} · its next step is yours: run the normal crew tick`] };
}

function cannotStart({ states, nodes }: TickWorld, spec: string): Map<string, string> {
  const state = states.get(spec);
  if (!state || !nodes) return new Map();
  return new Map(readySet(state, nodes).waiting.map(({ phase, reasons }) => [phase.id, `phase ${phase.id} ${reasons.join(", ")}`]));
}
