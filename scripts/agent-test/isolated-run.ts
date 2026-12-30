import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PACKAGE } from "../../skills/spec/tools/core/from-source";

// A folder outside the repo in which agents follow the committed guides. They find neither this test nor the spec it is about,
// and nothing they do reaches the hub or the terminal of whoever runs it. Their sessions stay in the run too, unless it borrows a
// home for its login.

export interface IsolatedRun {
  folder: string;
  plugin: string;
  env: Record<string, string>;
}

const HIDDEN = ["docs", "scripts", "skills/spec/tools/tests", "AGENTS.md", "CLAUDE.md", ".github"];

export function isolatedRun(folder: string, home: string | undefined): IsolatedRun {
  const plugin = join(folder, "plugin"), programs = join(folder, "programs"), ownHome = join(folder, "home");
  for (const each of [plugin, programs, ownHome]) mkdirSync(each, { recursive: true });
  // The messages come from the working tree and the guides from the commit.
  if (checked(["git", "status", "--porcelain"], PACKAGE)) throw Error("commit first: the agents get the guides of the last commit");
  checked(["git", "archive", "--output", join(folder, "plugin.tar"), "HEAD"], PACKAGE);
  checked(["tar", "-xf", join(folder, "plugin.tar"), "-C", plugin], folder);
  for (const path of HIDDEN) rmSync(join(plugin, path), { recursive: true, force: true });
  // A link would lead back to the repo.
  cpSync(join(PACKAGE, "node_modules"), join(plugin, "node_modules"), { recursive: true, dereference: true });
  for (const opensTab of ["osascript", "tmux"]) writeFileSync(join(programs, opensTab), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  writeFiles(ownHome, { ".gitconfig": "[user]\n\tname = Sam\n\temail = sam@example.com\n[init]\n\tdefaultBranch = main\n" });
  // Without a login of its own the app needs the real home. Its Git settings stay those of the run.
  return { folder, plugin, env: { HOME: home ?? ownHome, GIT_CONFIG_GLOBAL: join(ownHome, ".gitconfig"), USER: "sam", TMPDIR: folder, PATH: `${programs}:${process.env.PATH}`, SPEC_HUB: join(folder, "hub") } };
}

export function writeFiles(folder: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
}

export function checked(argv: string[], cwd: string, env?: Record<string, string>): string {
  const { exitCode, stdout, stderr } = Bun.spawnSync(argv, { cwd, ...(env && { env }) });
  if (exitCode !== 0) throw Error(`${argv.join(" ")}: ${stderr.toString() || stdout.toString()}`);
  return stdout.toString();
}
