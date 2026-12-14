import type { Git } from "../core/git";
import { DEFAULT_SETTINGS, parseSettings, SETTINGS_FILE, type DeploySetting } from "../playbook/settings";

export function baseSettings(git: Git, main: string) {
  const path = git.run(["--no-replace-objects", "ls-tree", main, "--", SETTINGS_FILE]);
  if (path.code || path.stderr) return;
  if (!path.stdout) return DEFAULT_SETTINGS;
  if (!path.stdout.startsWith("100644 blob ")) return;
  const policy = git.run(["--no-replace-objects", "cat-file", "blob", main + ":" + SETTINGS_FILE]);
  if (policy.code || policy.stderr) return;
  const { problems, settings } = parseSettings(policy.stdout);
  if (!problems.length) return settings;
}

function deployment(git: Git, base: string, head: string, deploy: DeploySetting) {
  const diff = git.run(["--no-replace-objects", "diff", "--no-ext-diff", "--no-renames", "--name-only", "-z", base + "..." + head, "--"]);
  if (diff.code || diff.stderr || !diff.stdout.endsWith("\0") || diff.stdout.includes("\uFFFD")) return;
  const paths = diff.stdout.slice(0, -1).split("\0");
  const globs = deploy.paths.map(pattern => new Bun.Glob(pattern));
  return paths.some(path => globs.some(glob => glob.match(path))) ? deploy.gate : null;
}

export function prPolicy(git: Git, base: string, head: string) {
  const settings = baseSettings(git, base);
  if (!settings) return;
  const { pr, checks, deploy } = settings;
  const deployGate = deploy ? deployment(git, base, head, deploy) : null;
  if (deployGate !== undefined) return { ship: pr.ship, method: pr.merge, external: checks.external, deployGate };
}
