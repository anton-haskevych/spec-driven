import { lstatSync, readdirSync, readFileSync, realpathSync, statSync, type Stats } from "node:fs";
import { basename, dirname, join, sep } from "node:path";
import { gitFailureReason, type Git } from "../core/git";
import type { Result } from "../core/result";
import { ranOutOfTime } from "../core/run";
import { UNCOMMITTED } from "./changes";
import { isSomebodys, madeBy } from "./made-again-rules";

// What a folder holds that would be gone with it, ignored files too. Entries as Git names them, so a whole ignored folder is
// one. The main folder's copy excuses a file, because a new folder gets its settings from there.

const LOOK_MS = 60_000;
// Settings are small. A bigger file isn't compared, and so it counts.
const MOST_COMPARED = 64 * 1024 * 1024;

// Git says all it can't read only on stderr, and still ends well.
const troubleOf = ({ code, stderr }: { code: number; stderr: string }): string | undefined =>
  code === 0 && !stderr.trim() ? undefined : gitFailureReason(stderr) || `exit ${code}`;

export function onlyCopiesIn(git: Git, folder: string, mainFolder: string, now = Date.now): Result<string[]> {
  const until = now() + LOOK_MS;
  const hidden = hiddenEdits(git, folder);
  if (!hidden.ok || hidden.value.length) return hidden;
  const status = git.run(["-C", folder, ...UNCOMMITTED, "--ignored=matching", "--ignore-submodules=none"], { timeoutMs: LOOK_MS });
  const trouble = ranOutOfTime(status) ? "Git took too long to list its files" : troubleOf(status);
  if (trouble !== undefined) return { ok: false, reason: trouble };
  const found: string[] = [];
  try {
    for (const entry of status.stdout.split("\0").filter(Boolean)) {
      const path = entry.slice(3);
      if (!entry.startsWith("!! ") || isOnlyCopy({ folder, mainFolder, hurry }, path)) found.push(path);
    }
  } catch (cause) {
    // What was found already is enough to keep it.
    if (!found.length) return { ok: false, reason: cause instanceof Error ? cause.message : String(cause) };
  }
  return { ok: true, value: found };

  function hurry() {
    if (now() > until) throw Error("it holds too much to look through in a minute");
  }
}

// Files that Git was told not to look at: skip-worktree (S) or assume-unchanged (lowercase). `git status` says nothing of them.
function hiddenEdits(git: Git, folder: string): Result<string[]> {
  const index = git.run(["-C", folder, "--no-optional-locks", "ls-files", "--cached", "-v", "-z"], { timeoutMs: LOOK_MS });
  const entries = index.stdout.split("\0"), isWhole = entries.pop() === "" && entries.every((entry) => /^[A-Za-z?] ./s.test(entry));
  const trouble = ranOutOfTime(index) ? "Git took too long to read its index" : troubleOf(index) ?? (isWhole ? undefined : "its index can't be read");
  if (trouble !== undefined) return { ok: false, reason: trouble };
  return { ok: true, value: entries.filter((entry) => !entry.startsWith("H ")).map((entry) => entry.slice(2)) };
}

interface Look { folder: string; mainFolder: string; hurry(): void }

function isOnlyCopy(look: Look, entry: string): boolean {
  const path = entry.replace(/\/$/, "");
  // Git goes into a folder that ignores its own content, and names that content.
  let isBuilt = false;
  for (let above = dirname(path); above !== "."; above = dirname(above)) {
    const made = madeAt(look, above);
    if (made === "again") return false;
    isBuilt ||= made === "built";
  }
  return holdsOne(look, path, isBuilt);
}

function holdsOne(look: Look, path: string, isBuilt: boolean): boolean {
  look.hurry();
  const name = basename(path), full = join(look.folder, path);
  // The main folder's repository of the same name has another history.
  if (name === ".git") return true;
  const stat = lstatSync(full, { throwIfNoEntry: false });
  if (!stat?.isFile() && !stat?.isDirectory()) return false;
  const made = madeAt(look, path);
  if (made === "again") return false;
  const isOutput = isBuilt || made === "built";
  if (stat.isDirectory()) return readdirSync(full).some((child) => holdsOne(look, `${path}/${child}`, isOutput));
  return isOutput ? isSomebodys(name) : !isInMain(look, path, stat);
}

const madeAt = ({ folder }: Look, path: string) => madeBy(basename(path), () => readdirSync(join(folder, dirname(path))));

function isInMain({ folder, mainFolder }: Look, path: string, { size }: Stats): boolean {
  if (size > MOST_COMPARED) return false;
  let main: string;
  try { main = realpathSync.native(join(mainFolder, path)); } catch { return false; }
  // A link into this folder is no copy of it.
  if (main.startsWith(folder + sep)) return false;
  const other = statSync(main);
  return other.isFile() && other.size === size && readFileSync(main).equals(readFileSync(join(folder, path)));
}
