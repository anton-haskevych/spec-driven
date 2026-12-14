import { lstatSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readIfPresent } from "../claims/atomic-file";
import { gitAt, gitCommonDir } from "../core/git";
import type { Runner } from "../core/run";

export interface LocalCrewOrigin {
  path: string;
  generation: string;
  spec: string;
}

// A disposable local bare repository has no PR service. An unreachable
// service or a missing remote is never evidence of this condition.
export function unhostedCrew(cwd: string, scope: LocalCrewOrigin, runner: Runner): boolean {
  try {
    const { path, generation } = scope;
    const root = dirname(path);
    const marker = join(path, "spec-driven-worker-trial");
    if (process.env.GIT_ALLOW_PROTOCOL !== "file" || !generation || realpathSync.native(path) !== path
      || ![tmpdir(), "/tmp"].some(parent => realpathSync.native(parent) === dirname(root))
      || !lstatSync(marker).isFile() || readIfPresent(marker) !== generation) return false;
    const git = gitAt(cwd, runner);
    const common = gitCommonDir(git);
    const bare = gitAt(path, runner);
    const remote = git.out(["remote"]);
    const local = bare.out(["rev-parse", "--is-bare-repository", "--absolute-git-dir"]);
    const upstream = bare.out(["remote"]);
    return common.ok && dirname(dirname(common.value)) === root && remote.ok && remote.value === "origin"
      && local.ok && local.value === "true\n" + path && upstream.ok && !upstream.value
      && [[], ["--push"]].every(flags => {
        const url = git.out(["remote", "get-url", ...flags, "--all", "origin"]);
        return url.ok && url.value === path;
      });
  } catch { return false; }
}
