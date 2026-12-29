import { isOffLimits } from "../../core/off-limits";
import type { CrewDeps } from "../../crew/deps";
import { isAllMoved, moveCrews, stillInFiles } from "../../crew/move/move-crews";
import { hearNews } from "../../crew/move/news";
import { movePorts } from "../../crew/move/move-ports";
import { projectCrews, type NotMoved, type ProjectCrews } from "../../crew/project-crews";
import { openHub } from "../../hub/open";
import { askRemote } from "../../old-files/ask-remote";
import { moveClaimsAndChanges } from "../../old-files/claims-and-changes";
import { ownSessionId } from "../../sessions/own";
import { sendPlanning } from "../../sync/sender-ports";
import { sendWhatIsLeft } from "../../sync/start-sender";
import { workerWorld } from "./worker-observation";
import { executionDeps } from "./runtime";

// Which old crew files are moved into the hub before a command runs. The six slots belong to the whole computer, so whoever
// starts somebody waits for every clone. Whoever only looks moves nothing.
export type Reach = "nothing" | Parameters<typeof moveCrews>[2];

// What an entry already opened, for the commands it dispatches.
export interface CrewsAtHand {
  crews?: ProjectCrews;
  deps?: CrewDeps;
}

// A command that only looks is dispatched without crews and opens them itself.
export function inCrews<T>(root: string, { crews, deps = executionDeps() }: CrewsAtHand, work: (crews: ProjectCrews, deps: CrewDeps) => Promise<T>): Promise<T> {
  return crews ? work(crews, deps) : withCrews(root, deps, "nothing", (found) => work(found, deps));
}

interface Told {
  tell?(line: string): void;
  // Nobody reads what this process says.
  unread?: true;
  folder?: string;
}

// The crews for one command, moved out of their old files first when that is still to do. What the move did is told beside
// the command's own output, which may be parsed.
export async function withCrews<T>(root: string, deps: CrewDeps, asked: Reach, work: (crews: ProjectCrews) => T | Promise<T>, { tell = console.error, folder, unread }: Told = {}): Promise<T> {
  const reach = asked !== "nothing" && isOffLimits(root, deps.runner) ? "nothing" : asked;
  const hub = openHub(folder);
  if (!hub.ok) throw Error(hub.reason);
  try {
    const found = projectCrews(hub.value, root, deps.runner, () => deps.now().getTime());
    if (!found.ok) throw Error(found.reason);
    const crews = found.value;
    const machineFolder = hub.value.folder;
    const self = ownSessionId(deps.env), who = self !== undefined && { self };
    // The claims and changes come after the crews. What nobody can read is told to whoever comes next.
    const finish = async (lines: readonly string[] = []) => {
      if (reach === "nothing") return;
      const more = await moveClaimsAndChanges({ hub: hub.value, runner: deps.runner, ask: askRemote(deps.runner, deps.asyncRunner, deps.upkeep), planning: sendPlanning, ...who }, crews);
      // Not every command asks the remote, and the last sender can have died.
      sendWhatIsLeft(hub.value, crews.project, crews.commonDir, Date.now());
      const news = unread ? undefined : hearNews(hub.value, crews.commonDir);
      if (news?.ok) for (const line of [...news.value, ...lines, ...more]) tell(line);
    };
    if (isAllMoved({ hub: hub.value, machineFolder }, crews.commonDir, reach === "every clone" ? reach : "own clone")) {
      await finish();
      return await work(crews);
    }
    // New ports ask the hosts again.
    const ports = () => movePorts(hub.value, workerWorld(crews, deps), { machineFolder, ...who });
    const look = () => stillInFiles(ports(), crews);
    const without = (notMoved: NotMoved | undefined): ProjectCrews =>
      notMoved ? { ...crews, notMoved: { ...notMoved, lookAgain: look } } : crews;
    if (reach === "nothing") return await work(without(await look()));
    const moved = await moveCrews(ports(), crews.commonDir, reach);
    if (!moved.ok) throw Error(moved.reason);
    const { lines, heldUp, notMoved } = moved.value;
    await finish(lines);
    return await work({ ...without(notMoved), ...(heldUp !== undefined && { heldUp }) });
  } finally {
    hub.value.close();
  }
}
