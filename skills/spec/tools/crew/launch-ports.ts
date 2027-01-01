import type { StartFacts } from "./start-evidence";
import type { Result } from "../core/result";
import type { WorkKind } from "../core/work-kind";
import { launchRequest } from "../launch/request";
import { staleLine, type PlaceFn } from "../launch/place-for-launch";
import type { LaunchObjection } from "./actions/launch-cloud";
import type { LaunchPorts } from "./actions/tick";
import type { CrewStore } from "./actions/worker-row";
import type { CrewDeps } from "./deps";
import { traitsOf } from "./host-traits";
import { placeWorker, writeBrief, type Assignment, type PlacedWorker } from "./prepare-worker";
import { clashWith, wasBegunBefore, type Worker } from "./rules/crews";
import { retryCheckout } from "./rules/cloud-destination";
import { unseenInCloud } from "./left-work";
import { workerStart } from "./start-request";

// How a new worker gets its folder and its first message. Only the process that took the slot knows what it is told, so
// this lives as long as that process and is never saved.

export interface Told extends Omit<Assignment, "overseer" | "instructions" | "begunBefore"> {
  work?: WorkKind;
  // The PR's changes request it is sent for, as its marker.
  review?: string;
}

// What the worker of a picked phase is told.
export const toldAbout = (pick: { facts?: StartFacts; mergeBack?: true } | undefined, notes: readonly string[]): Told =>
  ({ hold: false, notes, ...(pick?.facts?.work && { work: pick.facts.work }), ...(pick?.mergeBack && { mergeBack: true }) });

export interface LaunchWorld {
  deps: Pick<CrewDeps, "runner" | "env" | "now" | "claudeHome" | "plugin">;
  store: Pick<CrewStore, "read">;
  // Holds the lease it needs while it makes the folder.
  placeTree: PlaceFn;
  // Where the briefs are kept.
  briefs: string;
  toldTo(worker: Worker): Told;
  // Looks at the board again, now that the folder is there. Says why it should not start after all.
  objection(worker: Worker, remember?: (facts: StartFacts) => void): Promise<LaunchObjection | undefined>;
}

export type PlacementsOf = Pick<LaunchPorts, "place" | "request"> & {
  // The folder alone, for a worker that starts somewhere else.
  folder: LaunchPorts["place"];
  // What a person reads about the folder it got.
  placementOf(worker: Pick<Worker, "id">): string | undefined;
};

const refuse = (reason: string) => ({ ok: false, reason } as const);

export function launchPorts({ deps, store, placeTree, briefs, toldTo, objection }: LaunchWorld): PlacementsOf {
  const folders = new Map<string, PlacedWorker>();
  const crewOf = (worker: Worker) => store.read().runs.find(({ id }) => id === worker.run);
  const folder: LaunchPorts["place"] = async (worker) => {
    const crew = crewOf(worker);
    if (!crew) return refuse("its crew doesn't exist");
    const plugin = deps.plugin();
    if (!plugin.ok) return plugin;
    const placed = await placeWorker(deps, { ...worker, runner: crew.runner }, placeTree);
    if (!placed.ok) return placed;
    if (worker.cloud) {
      const rows = store.read(), checkout = { cwd: placed.value.tree, branch: placed.value.branch };
      const there = { ...worker, ...checkout };
      const changed = retryCheckout(rows, there) ?? clashWith(rows, there);
      if (changed) return refuse(changed);
      const edits = unseenInCloud(checkout.cwd, deps.runner);
      if (edits) return { ok: false, reason: edits, interrupted: checkout };
    }
    folders.set(worker.id, placed.value);
    const { tree, branch, head, progress } = placed.value;
    const { hold, review, mergeBack, work } = toldTo(worker);
    return { ok: true, value: { cwd: tree, branch, launch: {
      revision: plugin.value.revision, ...(work && { work }), ...(head && { head }), ...(progress && { progress }), ...(hold && { hold }), ...(review && { review }), ...(mergeBack && { mergeBack }), ...(!worker.cloud?.profile && traitsOf(worker).hasFolders && { home: deps.claudeHome }),
    } } };
  };
  return {
    folder,
    placementOf: ({ id }) => folders.get(id)?.placement,
    place: async (worker) => worker.cloud ? refuse("a worker in the cloud isn't started like one on this computer") : folder(worker),
    async request(worker, instructions): Promise<Result<ReturnType<typeof workerStart>>> {
      const folder = folders.get(worker.id), overseer = crewOf(worker)?.overseer;
      if (!folder || overseer === undefined) return refuse("nobody knows any more what it should be told");
      const { host, kind, spec, target, title } = worker;
      const told = toldTo(worker);
      const words = launchRequest([kind, spec, target, ...(told.hold ? ["hold"] : [])]);
      if (!words.ok) return words;
      const plugin = deps.plugin();
      if (!plugin.ok) return plugin;
      const against = await objection(worker);
      // A start that misses code is refused for it, and only this line says how the folder gets it.
      if (against !== undefined) return refuse([typeof against === "string" ? against : against.reason, staleLine(folder.placement)].filter(Boolean).join(". "));
      const brief = writeBrief(deps, briefs, worker, folder, { ...told, overseer, instructions, begunBefore: wasBegunBefore(store.read(), worker) });
      return { ok: true, value: workerStart({ runtime: host, cwd: folder.tree, title, request: words.value, brief, revision: plugin.value.revision }) };
    },
  };
}
