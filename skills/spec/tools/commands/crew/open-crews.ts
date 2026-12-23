import type { CrewDeps } from "../../crew/deps";
import { isAllMoved, moveCrews, stillInFiles } from "../../crew/move/move-crews";
import { hearNews } from "../../crew/move/news";
import { movePorts } from "../../crew/move/move-ports";
import { projectCrews, type NotMoved, type ProjectCrews } from "../../crew/project-crews";
import { openHub } from "../../hub/open";
import { ownSessionId } from "../../sessions/own";
import { betweenWrites } from "../../workspaces/admission";
import { workerWorld } from "./crew-workers";
import { executionDeps } from "./runtime";

// Which old crew files are moved into the hub before a command runs. The six slots belong to the whole computer, so whoever
// starts somebody waits for every clone. Whoever only looks moves nothing.
export type Reach = "nothing" | Parameters<typeof moveCrews>[2];

// What an entry already opened, for the commands it dispatches.
export interface CrewsAtHand {
  crews?: ProjectCrews;
  deps?: CrewDeps;
}

// A command that only looks is dispatched without crews and opens them itself. Asking hosts takes a while, and others may
// write meanwhile.
export function inCrews<T>(root: string, { crews, deps = executionDeps() }: CrewsAtHand, work: (crews: ProjectCrews, deps: CrewDeps) => Promise<T>): Promise<T> {
  return crews ? work(crews, deps) : betweenWrites(() => withCrews(root, deps, "nothing", (found) => work(found, deps)));
}

interface Told {
  tell?(line: string): void;
  // Nobody reads what this process says.
  unread?: true;
  folder?: string;
}

// The crews for one command, moved out of their old files first when that is still to do. It must not hold the writer
// lease yet, because the move keeps every other writer of the clone out. What the move did is told beside the command's own
// output, which may be parsed.
export async function withCrews<T>(root: string, deps: CrewDeps, reach: Reach, work: (crews: ProjectCrews) => T | Promise<T>, { tell = console.error, folder, unread }: Told = {}): Promise<T> {
  const hub = openHub(folder);
  if (!hub.ok) throw Error(hub.reason);
  try {
    const found = projectCrews(hub.value, root, deps.runner, () => deps.now().getTime());
    if (!found.ok) throw Error(found.reason);
    const crews = found.value;
    const machineFolder = hub.value.folder;
    // What nobody can read is told to whoever comes next.
    const told = () => {
      const news = reach === "nothing" || unread ? undefined : hearNews(hub.value, crews.commonDir);
      if (news?.ok) news.value.forEach((line) => tell(line));
    };
    if (isAllMoved({ hub: hub.value, machineFolder }, crews.commonDir, reach === "every clone" ? reach : "own clone")) {
      told();
      return await work(crews);
    }
    const self = ownSessionId(deps.env);
    // New ports ask the hosts again.
    const ports = () => movePorts(hub.value, workerWorld(crews, deps), { machineFolder, ...(self !== undefined && { self }) });
    const look = () => stillInFiles(ports(), crews);
    const without = (notMoved: NotMoved | undefined): ProjectCrews =>
      notMoved ? { ...crews, notMoved: { ...notMoved, lookAgain: look } } : crews;
    if (reach === "nothing") return await work(without(await look()));
    const moved = await moveCrews(ports(), crews.commonDir, reach);
    if (!moved.ok) throw Error(moved.reason);
    const { lines, heldUp, notMoved } = moved.value;
    told();
    if (!unread) for (const line of lines) tell(line);
    return await work({ ...without(notMoved), ...(heldUp !== undefined && { heldUp }) });
  } finally {
    hub.value.close();
  }
}
