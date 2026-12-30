import { join } from "node:path";
import { gitAt } from "../core/git";
import { parsePorcelainZ } from "../core/git-status";
import type { Runner } from "../core/run";
import { knownDefaultBranch } from "../mainline/default-branch";
import { listSpecs, locateSpecFile } from "../core/spec-folders";

export function specsInPlay(projectDir: string, runner: Runner): string[] | undefined {
  const git = gitAt(projectDir, runner), toplevel = git.run(["rev-parse", "--show-toplevel"]);
  if (toplevel.code !== 0) return undefined;

  const root = toplevel.stdout.trim();
  const paths = [...branchCommitPaths(projectDir, runner), ...parsePorcelainZ(git.run(["status", "--porcelain", "-z", "--untracked-files=all"]).stdout)];
  const projectSpecs = new Set(listSpecs(projectDir).map((spec) => spec.name));
  const names = paths.flatMap((path) => locateSpecFile(join(root, path))?.spec.name ?? []);
  return [...new Set(names)].filter((name) => projectSpecs.has(name)).sort();
}

function branchCommitPaths(cwd: string, runner: Runner): string[] {
  const branch = knownDefaultBranch(gitAt(cwd, runner));
  if (!branch) return [];
  const base = runner.run(["git", "merge-base", "HEAD", `origin/${branch}`], { cwd });
  if (base.code !== 0) return [];
  const log = runner.run(["git", "log", "--name-only", "--format=", `${base.stdout.trim()}..HEAD`], { cwd });
  return log.code === 0 ? log.stdout.split("\n").filter(Boolean) : [];
}
