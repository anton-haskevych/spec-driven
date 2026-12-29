import { isOffLimits } from "../../core/off-limits";
import type { CrewDeps } from "../../crew/deps";
import { isAllMoved, moveCrews } from "../../crew/move/move-crews";
import { hearNews } from "../../crew/move/news";
import { movePorts } from "../../crew/move/move-ports";
import type { ProjectCrews } from "../../crew/project-crews";
import { inspectedCrews, openCrews, withOldFiles } from "./open-crews";
import { askRemote } from "../../old-files/ask-remote";
import { moveClaimsAndChanges } from "../../old-files/claims-and-changes";
import { ownSessionId } from "../../sessions/own";
import { sendPlanning } from "../../sync/sender-ports";
import { sendWhatIsLeft } from "../../sync/start-sender";
import { workerWorld } from "./worker-observation";

// Which old crew files are moved into the hub before a command runs. The six slots belong to the whole computer, so whoever
// starts somebody waits for every clone. Whoever only looks moves nothing.
export type Reach = "nothing" | Parameters<typeof moveCrews>[2];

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
  return openCrews(root, deps, folder, async crews => {
    if (reach === "nothing") return work(await inspectedCrews(crews, deps));
    const { hub } = crews;
    const machineFolder = hub.folder;
    const self = ownSessionId(deps.env), who = self !== undefined && { self };
    // The claims and changes come after the crews. What nobody can read is told to whoever comes next.
    const finish = async (lines: readonly string[] = []) => {
      const more = await moveClaimsAndChanges({ hub, runner: deps.runner, ask: askRemote(deps.runner, deps.asyncRunner, deps.upkeep), planning: sendPlanning, ...who }, crews);
      // Not every command asks the remote, and the last sender can have died.
      sendWhatIsLeft(hub, crews.project, crews.commonDir, Date.now());
      const news = unread ? undefined : hearNews(hub, crews.commonDir);
      if (news?.ok) for (const line of [...news.value, ...lines, ...more]) tell(line);
    };
    if (isAllMoved({ hub, machineFolder }, crews.commonDir, reach === "every clone" ? reach : "own clone")) {
      await finish();
      return await work(crews);
    }
    const ports = movePorts(hub, workerWorld(crews, deps), { machineFolder, ...who });
    const moved = await moveCrews(ports, crews.commonDir, reach);
    if (!moved.ok) throw Error(moved.reason);
    const { lines, heldUp, notMoved } = moved.value;
    await finish(lines);
    return await work({ ...withOldFiles(crews, deps, notMoved), ...(heldUp !== undefined && { heldUp }) });
  });
}
