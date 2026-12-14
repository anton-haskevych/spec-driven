import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { authorName, gitAt, gitCommonDir, runnerName } from "../core/git";
import { systemRunner } from "../core/run";
import { SETTINGS_FILE } from "../playbook/settings";
import { loadProtectedWorkspaces } from "../workspaces/list";
import { launchFixtureTarget, project, ProofRefusal } from "./installed-file-proof-catalogs";

export function checkLaunchProject(root: string) {
  const sandbox = project(root, true);
  const { git, origin, key } = sandbox;
  const pilot = join(root, "pilot");
  const target = launchFixtureTarget(root);
  const evidence = join(root, "evidence");
  const trees = loadProtectedWorkspaces(git);
  const head = gitAt(origin, systemRunner).out(["symbolic-ref", "HEAD"]);
  if (!head.ok || head.value !== "refs/heads/main" || !lstatSync(evidence).isDirectory() || realpathSync(evidence) !== evidence
    || !trees.ok || trees.value.length !== 2 || trees.value.some(t => t.detached || t.prunable || t.locked)
    || !trees.value.some(t => t.isMain && t.path === pilot && t.branch === "main")
    || !trees.value.some(t => !t.isMain && t.path === target && ["feat/alpha", "feat/alpha-pr-a"].includes(t.branch ?? "")))
    throw new ProofRefusal("Expected only the launch pilot and its assigned alpha worktree.");
  const { GIT_AUTHOR_NAME, GIT_COMMITTER_NAME, GIT_AUTHOR_EMAIL, GIT_COMMITTER_EMAIL } = process.env;
  if (!GIT_AUTHOR_NAME || GIT_AUTHOR_NAME !== GIT_COMMITTER_NAME || !GIT_AUTHOR_EMAIL || GIT_AUTHOR_EMAIL !== GIT_COMMITTER_EMAIL)
    throw new ProofRefusal("Expected the same explicit Git author and committer.");
  const settings = readFileSync(join(pilot, SETTINGS_FILE), "utf8");
  for (const dir of [pilot, target]) {
    const repo = gitAt(dir, systemRunner);
    const common = gitCommonDir(repo);
    const pinned = claimOriginKey(repo);
    const name = runnerName(repo);
    const committed = repo.run(["--no-replace-objects", "show", "HEAD:" + SETTINGS_FILE]);
    if (realpathSync(dir) !== dir || !common.ok || common.value !== join(pilot, ".git")
      || !pinned.ok || pinned.value !== key || !name.ok || name.value !== GIT_AUTHOR_NAME || authorName(repo) !== name.value
      || committed.code || committed.stderr || committed.stdout !== settings || readFileSync(join(dir, SETTINGS_FILE), "utf8") !== settings)
      throw new ProofRefusal("Project, settings or Git identity changed.");
  }
  return { ...sandbox, pilot, target };
}
