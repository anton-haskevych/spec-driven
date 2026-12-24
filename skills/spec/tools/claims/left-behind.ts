import { existsSync } from "node:fs";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { commitsOnNoRemote, uncommittedPaths } from "../workspaces/changes";
import type { LeftBehind } from "./release-rules";
import type { HeldClaim } from "./rules";

export const NOTHING_LEFT: LeftBehind = { files: 0, commits: 0 };

export function leftIn(cwd: string, runner: Runner): LeftBehind {
  if (!existsSync(cwd)) return NOTHING_LEFT;
  const git = gitAt(cwd, runner), edited = uncommittedPaths(git), ahead = commitsOnNoRemote(git);
  if (!edited.ok) return { unread: edited.reason };
  if (!ahead.ok) return { unread: ahead.reason };
  return { files: edited.value.length, commits: ahead.value.kind === "count" ? ahead.value.commits : 0 };
}

// Whose session ended keeps its phase only for what it left, so whoever sees that claim sees what that is.
export const withLeftWork = (claims: readonly HeldClaim[], runner: Runner): HeldClaim[] =>
  claims.map((held) => held.status === "closed" ? { ...held, left: leftIn(held.claim.workspace, runner) } : held);
