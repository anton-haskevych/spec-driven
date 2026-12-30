import { gitAt } from "../core/git";
import { readWaitingFolders } from "../workspaces/shared-look";
import { loadBoardInputs, type BoardRunners } from "./load";

// What nobody waits for: the folders of this clone as the next command wants to know them. First those that changed, by the
// look that a crew takes, and then those that waited longest.
export async function catchUpOnFolders(mainDir: string, runners: BoardRunners, now: () => Date): Promise<void> {
  // A board that can't be put together still has folders to read.
  await loadBoardInputs(mainDir, { local: false, readNow: "nothing", onlyShows: true }, runners, now()).catch(() => undefined);
  await readWaitingFolders(gitAt(mainDir, runners.runner), runners.asyncRunner, () => now().getTime());
}
