import { gitAt, gitCommonDir, type Git } from "../core/git";
import { defaultBranch, type Runner } from "../core/run";
import { inMainFolder } from "../workspaces/main-folder-turn";
import { syncLine, syncMain, type MainSync } from "./sync-main";

// For a session that starts to read or push here, so it doesn't go by an old main. A waiting session's rounds do the same
// (sync/main-folder.ts). What it says is for the person. Undefined: this folder doesn't have the default branch.
export function bringMainFolder(projectDir: string, runner: Runner): string | undefined {
  const branch = defaultBranch(projectDir, runner);
  if (!branch) return;
  const result = broughtMain(gitAt(projectDir, runner), branch);
  return syncLine(result.kind === "refused" ? { ...result, next: undefined } : result);
}

function broughtMain(git: Git, branch: string): MainSync {
  const common = gitCommonDir(git);
  const synced = common.ok ? inMainFolder(common.value, () => syncMain(git, branch)) : common;
  return synced.ok ? synced.value : { kind: "refused", branch, behind: 0, reason: synced.reason };
}
