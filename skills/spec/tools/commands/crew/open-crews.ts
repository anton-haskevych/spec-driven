import type { CrewDeps } from "../../crew/deps";
import { isAllMoved, moveCrews } from "../../crew/move/move-crews";
import { movePorts } from "../../crew/move/move-ports";
import { projectCrews, type ProjectCrews } from "../../crew/project-crews";
import { openHub } from "../../hub/open";
import { ownSessionId } from "../../sessions/own";
import { betweenWrites } from "../../workspaces/admission";
import { workerWorld } from "./crew-workers";
import { executionDeps } from "./runtime";

// The six slots belong to the whole computer, so whoever starts somebody waits for every clone.
export type Reach = Parameters<typeof moveCrews>[2];

// What an entry already opened, for the commands it dispatches.
export interface CrewsAtHand {
  crews?: ProjectCrews;
  deps?: CrewDeps;
}

// A command that only looks is dispatched without crews and opens them itself. It may still be the first one that finds the
// old files, and moving them waits for every writer, also for the one around it.
export function inCrews<T>(root: string, { crews, deps = executionDeps() }: CrewsAtHand, work: (crews: ProjectCrews, deps: CrewDeps) => Promise<T>): Promise<T> {
  return crews ? work(crews, deps) : betweenWrites(() => withCrews(root, deps, "own clone", (found) => work(found, deps)));
}

// The crews for one command, moved out of their old files first when that is still to do. It must not hold the writer
// lease yet, because the move keeps every other writer of the clone out. What the move did is told beside the command's own
// output, which may be parsed.
export async function withCrews<T>(root: string, deps: CrewDeps, reach: Reach, work: (crews: ProjectCrews) => T | Promise<T>, { tell = console.error, folder }: { tell?(line: string): void; folder?: string } = {}): Promise<T> {
  const hub = openHub(folder);
  if (!hub.ok) throw Error(hub.reason);
  try {
    const found = projectCrews(hub.value, root, deps.runner, () => deps.now().getTime());
    if (!found.ok) throw Error(found.reason);
    const crews = found.value;
    const machineFolder = hub.value.folder;
    if (isAllMoved({ hub: hub.value, machineFolder }, crews.commonDir, reach)) return await work(crews);
    const self = ownSessionId(deps.env);
    const moved = await moveCrews(movePorts(hub.value, workerWorld(crews, deps), { machineFolder, ...(self !== undefined && { self }) }), crews.commonDir, reach);
    if (!moved.ok) throw Error(moved.reason);
    const { lines, heldUp } = moved.value;
    for (const line of lines) tell(line);
    return await work(heldUp === undefined ? crews : { ...crews, heldUp });
  } finally {
    hub.value.close();
  }
}
