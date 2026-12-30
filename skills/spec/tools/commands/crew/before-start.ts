import type { BoardInputs } from "../../board/inputs";
import { gitAt } from "../../core/git";
import { branchHistory } from "../../crew/branch-history";
import type { CrewDeps } from "../../crew/deps";
import { listedOrigin } from "../../crew/listed-branches";
import { existingSpecBranches, specBranchRefusal } from "../../crew/spec-branch-start";
import { inFlightOverlaps } from "../../graph/overlap";
import { readySet } from "../../ready/ready-set";
import { neighborsOf } from "../../ready/neighbors";
import { startsByItself } from "../../ready/who-runs";
import type { selectionWorld } from "./tick-ports";

// What a crew would run into, for whoever looks before it starts.

// Why the shared branch of this spec could not be cut now, as far as this computer knows. The start asks origin again.
export async function branchProblem(root: string, spec: string, inputs: BoardInputs, deps: Pick<CrewDeps, "runner">, shipAlone: string[]): Promise<string | undefined> {
  const plan = inputs.plans.joined(spec);
  if (plan?.spec.specBranch || !plan) return undefined;
  const git = gitAt(root, deps.runner);
  const origin = listedOrigin(git, inputs.prs), existing = existingSpecBranches(git, origin, spec);
  if (!existing.ok) return existing.reason;
  const cutFrom = inputs.base.sha;
  const history = await branchHistory(git, origin, cutFrom, spec, existing.value);
  if ("reason" in history) return history.reason;
  return specBranchRefusal({ spec, plan, specBranch: { cutFrom, shipAlone, isolated: history.isolated }, existing: existing.value,
    graph: { nodes: inputs.nodes, neighbors: neighborsOf(inputs.nodes, ({ name }) => inputs.states.get(name)) } });
}

export function firstConflict(world: ReturnType<typeof selectionWorld>, spec: string): string | undefined {
  for (const row of world.ready) {
    if (row.spec !== spec) continue;
    if (row.next !== "execute") return row.stale ?? row.next + " first";
    if (row.treeBusy) return `${row.phase} tree busy · ${row.treeBusy}`;
    if (row.onlyOn || row.readyIn) return row.phase + " needs publication";
    if (row.safe) continue;
    const clash = inFlightOverlaps(world.nodes, spec, new Set(row.sharesWith))[0];
    return row.phase + (clash ? ` overlaps ${clash.other} on ${clash.shared.join(", ")}. Inspect the edits.` : " waits for shared files");
  }
  const state = world.states.get(spec);
  if (!state || world.ready.some(row => row.spec === spec)) return;
  const blocked = readySet(state, world.nodes).waiting.find(w => startsByItself(spec, w.phase));
  if (blocked) return blocked.phase.id + " " + blocked.reasons.join(", ");
}
