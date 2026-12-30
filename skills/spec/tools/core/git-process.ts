import { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { RunOptions, RunResult } from "./run";

const APPLE_WRAPPER = "/usr/bin/git";
const XCODE_LINK = "/var/db/xcode_select_link";
// Without the link nobody chose an Xcode, and the wrapper takes the first of these.
const DEFAULT_TOOLS = ["/Applications/Xcode.app/Contents/Developer", "/Library/Developer/CommandLineTools"];

let selected: string | undefined;
function appleGit(): string | undefined {
  if (selected && existsSync(selected)) return selected;
  try {
    const chosen = lstatSync(XCODE_LINK, { throwIfNoEntry: false }) ? [readlinkSync(XCODE_LINK)] : DEFAULT_TOOLS;
    return selected = chosen.map((tools) => join(tools, "usr/bin/git")).find((path) => existsSync(path));
  } catch { return selected = undefined; }
}

// /usr/bin/git on a Mac looks up the selected Xcode on every call, which about doubles its cost.
// Start that Xcode's git directly. A git found earlier on PATH, or a chosen toolchain, still wins.
export function gitExecutable(argv: readonly string[], options: RunOptions = {}): readonly string[] {
  if (argv[0] !== "git" || process.platform !== "darwin") return argv;
  const env = { ...process.env, ...options.env };
  if (env.DEVELOPER_DIR || env.TOOLCHAINS || Bun.which("git", { PATH: env.PATH }) !== APPLE_WRAPPER) return argv;
  const git = appleGit();
  return git ? [git, ...argv.slice(1)] : argv;
}

// The Git command and what follows it, after Git's own options. Empty for any other program.
export function gitCommand(argv: readonly string[]): readonly string[] {
  if (argv[0] !== "git" && !argv[0]?.endsWith("/git")) return [];
  let i = 1;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === "-C" || arg === "-c") i += 2;
    else if (arg?.startsWith("--") && arg !== "--") i++;
    else break;
  }
  return argv.slice(i);
}

// Git's file monitor can stop answering, and then any command that reads the index waits forever.
// Set through the environment, so the git that hooks start skips it too. The repo's own setting stays as it is.
export function withoutFileMonitor(argv: readonly string[], options: RunOptions): RunOptions {
  return argv[0] === "git" || argv[0]?.endsWith("/git") ? withGitSetting(options, "core.fsmonitor", "false") : options;
}

// A setting for one call, beside those that the environment already has.
export function withGitSetting(options: RunOptions, key: string, value: string): RunOptions {
  const set = Number({ ...process.env, ...options.env }.GIT_CONFIG_COUNT || 0);
  if (!Number.isSafeInteger(set) || set < 0) return options;
  return { ...options, env: { ...options.env, GIT_CONFIG_COUNT: String(set + 1),
    ["GIT_CONFIG_KEY_" + set]: key, ["GIT_CONFIG_VALUE_" + set]: value } };
}

const COMMON_DIR = ["rev-parse", "--path-format=absolute", "--git-common-dir"].join(" ");
const MOVES_DISCOVERY = ["GIT_DIR", "GIT_COMMON_DIR", "GIT_WORK_TREE", "GIT_CEILING_DIRECTORIES", "GIT_DISCOVERY_ACROSS_FILESYSTEM"];

// The most repeated question in every command. Git's own files answer it without a process.
// Nothing is remembered between calls. Any unusual layout returns undefined and git decides.
export function commonDirOnDisk(argv: readonly string[], options: RunOptions = {}): RunResult | undefined {
  if (argv.length !== 4 || argv.slice(1).join(" ") !== COMMON_DIR) return;
  const env = { ...process.env, ...options.env };
  if (MOVES_DISCOVERY.some(key => env[key] !== undefined) || !plainGit(argv[0]!, env.PATH)) return;
  try {
    const common = findCommonDir(realpathSync(options.cwd ?? process.cwd()));
    return common ? { code: 0, stdout: common + "\n", stderr: "" } : undefined;
  } catch { return; }
}

// A stand-in git on PATH must still be called.
function plainGit(command: string, PATH: string | undefined) {
  const path = command === "git" ? Bun.which("git", { PATH }) : command;
  if (!path) return false;
  const real = realpathSync(path);
  return real === APPLE_WRAPPER || real === appleGit() || real.startsWith("/opt/homebrew/Cellar/git/");
}

function isGitDir(path: string) {
  return ["HEAD", "objects", "refs"].every(name => existsSync(join(path, name)));
}

function findCommonDir(start: string): string | undefined {
  const device = statSync(start).dev;
  for (let dir = start; ; dir = dirname(dir)) {
    if (statSync(dir).dev !== device || isGitDir(dir)) return;
    const entry = join(dir, ".git");
    const stat = statSync(entry, { throwIfNoEntry: false });
    if (stat) {
      if (stat.uid !== process.getuid?.() || statSync(dir).uid !== stat.uid) return;
      const common = stat.isDirectory() ? entry : linkedCommonDir(dir, entry);
      return common && isGitDir(common) ? realpathSync(common) : undefined;
    }
    if (dir === dirname(dir)) return;
  }
}

function linkedCommonDir(dir: string, entry: string): string | undefined {
  const target = /^gitdir: (.+)\n?$/.exec(readFileSync(entry, "utf8"))?.[1];
  if (!target) return;
  const gitDir = resolve(dir, target);
  if (!existsSync(join(gitDir, "HEAD"))) return;
  const pointer = join(gitDir, "commondir");
  return existsSync(pointer) ? resolve(gitDir, readFileSync(pointer, "utf8").trimEnd()) : gitDir;
}
