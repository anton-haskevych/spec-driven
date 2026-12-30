import { gitAt, gitCommonDir, type Git } from "../core/git";
import { hasCommit } from "../core/local-commits";
import type { Runner } from "../core/run";
import { defaultBranch } from "../sync/default-branch";
import { read } from "../hub/open";
import { newestMain } from "../mainline/newest-main";
import { sharedMain } from "../sync/shared";
import { fromHub } from "../workspaces/clone-hub";
import { inMainFolder } from "../workspaces/main-folder-turn";
import { syncLine, syncMain, type MainSync } from "./sync-main";

// While anybody works here, main is looked at more often than this.
const FRESH_MS = 10 * 60_000;

// For a session that starts to read specs here. It goes by the main that this computer knows, and asks origin when nobody
// looked for a while: the first one in the morning would read yesterday's specs. Rounds do the same (sync/main-folder.ts).
// What it says is for the person. Undefined: this folder doesn't have the default branch.
export function bringMainFolder(projectDir: string, runner: Runner, now: Date): string | undefined {
  const branch = defaultBranch(projectDir, runner);
  if (!branch) return;
  const result = broughtMain(gitAt(projectDir, runner), branch, now.getTime());
  return syncLine(result.kind === "refused" ? { ...result, next: undefined } : result);
}

function broughtMain(git: Git, branch: string, now: number): MainSync {
  const pinned = lookedAt(git) > now - FRESH_MS ? known(git, branch) : undefined;
  const common = gitCommonDir(git);
  const synced = common.ok ? inMainFolder(common.value, () => syncMain(git, branch, pinned)) : common;
  return synced.ok ? synced.value : { kind: "refused", branch, behind: 0, reason: synced.reason };
}

function known(git: Git, branch: string) {
  const { sha } = newestMain(git, branch, sharedMain(git), hasCommit), source = git.out(["rev-parse", "HEAD"]);
  return sha !== undefined && source.ok ? { tip: { ok: true as const, value: sha }, source: source.value } : undefined;
}

// 0: never, or there is no hub to say so.
function lookedAt(git: Git): number {
  const at = fromHub(git, (hub, project) => read(hub, (db) => db.query<{ at: number | null }, [string]>("SELECT main_at AS at FROM synced WHERE project = ?").get(project)?.at ?? 0));
  return at?.ok ? at.value : 0;
}
