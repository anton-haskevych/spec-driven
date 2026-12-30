import type { BoardInputs } from "../board/inputs";
import type { ReadyRow } from "../board/model";
import type { SpecState } from "../core/spec-state";
import { inFlightOverlaps } from "../graph/overlap";
import type { SpecLayout } from "../pr/groups";
import { shareFiles } from "../ready/ready-set";
import type { IncompleteFolder } from "../workspaces/scan";

interface Observed extends Pick<BoardInputs, "incomplete" | "claims"> {
  states: ReadonlyMap<string, SpecState>;
  layouts: ReadonlyMap<string, SpecLayout>;
  nodes?: BoardInputs["nodes"];
  plans?: BoardInputs["plans"];
}

interface Work { spec: string; phase: string }

export function workspaceProblem(world: Observed, work: Work, folder?: string): string | undefined {
  for (const issue of world.incomplete ?? []) {
    const why = issue.workspace.path === folder ? "selected checkout" : possibleOverlap(world, work, issue);
    if (why) return `${issue.workspace.path} (${why}): ${issue.reason}`;
  }
}

// Work that only waits because a folder couldn't be read just now. Nothing on the board changes when it can be again.
export function waitsForFolder(world: Observed & { ready: readonly ReadyRow[] }): boolean {
  const incomplete = world.incomplete?.filter(({ kind }) => kind === "timeout" || kind === "unreadable") ?? [];
  return incomplete.length > 0 && world.ready.some(({ spec, phase, next, target }) => next === "execute" && phase !== undefined
    && workspaceProblem({ ...world, incomplete }, { spec, phase }, target && "workspace" in target ? target.workspace : undefined) !== undefined);
}

function possibleOverlap(world: Observed, { spec, phase }: Work, { workspace, specs }: IncompleteFolder) {
  const target = world.states.get(spec)?.phases.find(p => p.id === phase);
  if (!target || !world.nodes || !world.plans?.isJoined(spec)) return "cannot verify phase activity";
  const placed = ownPlaceOn(world, workspace.branch);
  if (placed?.spec === spec && (placed.phase.id === phase || shareFiles(target, placed.phase))) return "shared checkout or files";
  const owners = new Set<string>();
  for (const { claim } of world.claims) if (claim.workspace === workspace.path && !(claim.spec === placed?.spec && claim.phase === placed.phase.id)) owners.add(claim.spec);
  // The documents of its spec that a setup or check changes in its own folder are about its own phase.
  const documented = specs.filter(name => name !== placed?.spec);
  if (owners.has(spec) || documented.includes(spec)) return "possible work on " + spec;
  if (placed && placed.spec !== spec) owners.add(placed.spec);
  let identified = placed !== undefined;
  for (const [other, layout] of world.layouts) {
    if (layout.finalPr?.head === workspace.branch) owners.add(other);
    for (const group of layout.groups.values()) {
      if (group.branch !== workspace.branch) continue;
      identified = true;
      if (other !== spec) owners.add(other);
      else if (group.phases.some(p => p.id === phase || shareFiles(target, p))) return "shared checkout or files";
    }
  }
  if (owners.has(spec)) return "shared delivery branch";
  if (!identified && !owners.size) return "unknown workspace owner";
  for (const name of documented) owners.add(name);
  if ([...owners].some(name => !world.nodes?.has(name))) return "unknown workspace owner";
  const overlap = inFlightOverlaps(world.nodes, spec, owners)[0];
  if (overlap) return `shares ${overlap.shared.join(", ")} with ${overlap.other}`;
}

function ownPlaceOn({ layouts, states }: Observed, branch: string | undefined) {
  for (const [spec, { ownPlaces }] of layouts) {
    const phase = states.get(spec)?.phases.find(({ id }) => ownPlaces.get(id)?.branch === branch);
    if (branch !== undefined && phase) return { spec, phase };
  }
}
