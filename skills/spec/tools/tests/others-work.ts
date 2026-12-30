import { gitAt, gitCommonDir } from "../core/git";
import type { Runner } from "../core/run";
import { change } from "../hub/change";
import { openHub } from "../hub/open";
import { bringUpToDate } from "../sync/bring-up-to-date";
import { bringLeftWork } from "../sync/left-work";
import { projectHere } from "../workspaces/clone-hub";
import { valueOf } from "./hub-fixture";
import { runnersOf } from "./send-here";

// What a round and the process behind it do about branches and saved copies, once and here. Rounds list those once a minute,
// so the last time is forgotten first.
export async function seeOthersWork(dir: string, runner: Runner, now = Date.now()): Promise<void> {
  const git = gitAt(dir, runner), { asyncRunner: network } = runnersOf(runner);
  const here = projectHere(git), commonDir = valueOf(gitCommonDir(git));
  const hub = valueOf(openHub());
  try {
    valueOf(change(hub, (db) => (db.run("UPDATE synced SET left_at = NULL WHERE project = ?", [here!.project]), { ok: true, value: undefined, events: "bookkeeping" })));
    await bringUpToDate(dir, { runner, asyncRunner: network }, { every: 0, now: () => now });
    await bringLeftWork(hub, here!.project, { cwd: dir, git, network }, commonDir, [], () => now);
  } finally { hub.close(); }
}
