import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync, type Stats } from "node:fs";
import { basename, dirname, join, sep } from "node:path";
import { gitFailureReason, type Git } from "../core/git";
import type { Result } from "../core/result";
import { ranOutOfTime } from "../core/run";
import { UNCOMMITTED } from "./changes";
import { leftInLog } from "./left-commits";
import { isSomebodys, madeBy } from "./made-again-rules";

// What a folder holds that would be gone with it, ignored files too. Entries as Git names them, so a whole ignored folder is
// one. The main folder's copy excuses a file, because a new folder gets its settings from there, and so does a commit.

const LOOK_MS = 60_000;
// Settings are small. A bigger file isn't compared, and so it counts.
const MOST_COMPARED = 64 * 1024 * 1024;

// Git says all it can't read only on stderr, and still ends well.
const troubleOf = ({ code, stderr }: { code: number; stderr: string }): string | undefined =>
  code === 0 && !stderr.trim() ? undefined : gitFailureReason(stderr) || `exit ${code}`;

export function onlyCopiesIn(git: Git, folder: string, mainFolder: string, now = Date.now): Result<string[]> {
  const until = now() + LOOK_MS;
  const index = readIndex(git, folder);
  if (!index.ok) return index;
  const { hidden, blobs } = index.value;
  if (hidden.length) return { ok: true, value: hidden };
  const left = leftInLog(git, folder, LOOK_MS);
  if (!left.ok) return left;
  const status = git.run(["-C", folder, ...UNCOMMITTED, "--ignored=matching", "--ignore-submodules=none"], { timeoutMs: LOOK_MS });
  const trouble = ranOutOfTime(status) ? "Git took too long to list its files" : troubleOf(status);
  if (trouble !== undefined) return { ok: false, reason: trouble };
  const found = left.value.map((path) => `${path} (in a commit that was thrown away)`);
  try {
    for (const entry of status.stdout.split("\0").filter(Boolean)) {
      const path = entry.slice(3);
      if (!entry.startsWith("!! ") || isOnlyCopy({ folder, mainFolder, blobs, hurry }, path)) found.push(path);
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

const ENTRY = /^([A-Za-z?]) \d{6} ([0-9a-f]+) \d\t(.+)$/s;

// `hidden`: files that Git was told not to look at, skip-worktree (S) or assume-unchanged (lowercase). `git status` says
// nothing of them. `blobs`: what is in the others.
function readIndex(git: Git, folder: string): Result<{ hidden: string[]; blobs: ReadonlySet<string> }> {
  const listed = git.run(["-C", folder, "--no-optional-locks", "ls-files", "--cached", "-v", "-s", "-z"], { timeoutMs: LOOK_MS });
  const lines = listed.stdout.split("\0"), isWhole = lines.pop() === "", entries = lines.map((line) => ENTRY.exec(line));
  const trouble = ranOutOfTime(listed) ? "Git took too long to read its index" : troubleOf(listed) ?? (isWhole && entries.every(Boolean) ? undefined : "its index can't be read");
  if (trouble !== undefined) return { ok: false, reason: trouble };
  return { ok: true, value: { hidden: entries.flatMap((entry) => entry?.[3] && entry[1] !== "H" ? [entry[3]] : []), blobs: new Set(entries.flatMap((entry) => entry?.[2] ?? [])) } };
}

interface Look { folder: string; mainFolder: string; blobs: ReadonlySet<string>; hurry(): void }

function isOnlyCopy(look: Look, entry: string): boolean {
  const path = entry.replace(/\/$/, "");
  // Git goes into a folder that ignores its own content, and names that content.
  let isBuilt = false;
  for (let above = dirname(path); above !== "."; above = dirname(above)) {
    const made = madeAt(look, above);
    if (made === "installed") return (dirname(path) === above || (dirname(dirname(path)) === above && isScope(basename(dirname(path))))) && holdsOwnPackage(look, path);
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
  if (made === "installed") return stat.isDirectory() && readdirSync(full).some((child) => holdsOwnPackage(look, `${path}/${child}`));
  const isOutput = isBuilt || made === "built";
  if (stat.isDirectory()) return readdirSync(full).some((child) => holdsOne(look, `${path}/${child}`, isOutput));
  return (!isOutput || isSomebodys(name)) && !isElsewhere(look, path, stat);
}

const isScope = (name: string) => name.startsWith("@");

// `path`: directly among installed packages. What is inside one came with it, except a repository, where somebody works.
function holdsOwnPackage(look: Look, path: string): boolean {
  look.hurry();
  const name = basename(path), full = join(look.folder, path), stat = lstatSync(full, { throwIfNoEntry: false });
  if (stat?.isFile()) return isSomebodys(name) && !isElsewhere(look, path, stat);
  if (stat?.isDirectory() && isScope(name)) return readdirSync(full).some((child) => holdsOwnPackage(look, `${path}/${child}`));
  // One can be a link to where it is stored, here or outside.
  return existsSync(join(full, ".git")) && realpathSync.native(full).startsWith(look.folder + sep);
}

const madeAt = ({ folder }: Look, path: string) => madeBy(basename(path), () => readdirSync(join(folder, dirname(path))));

function isElsewhere(look: Look, path: string, { size }: Stats): boolean {
  if (size > MOST_COMPARED) return false;
  const content = readFileSync(join(look.folder, path));
  return look.blobs.has(createHash("sha1").update(`blob ${content.length}\0`).update(content).digest("hex")) || isInMain(look, path, content);
}

function isInMain({ folder, mainFolder }: Look, path: string, content: Buffer): boolean {
  let main: string;
  try { main = realpathSync.native(join(mainFolder, path)); } catch { return false; }
  // A link into this folder is no copy of it.
  if (main.startsWith(folder + sep)) return false;
  const other = statSync(main);
  return other.isFile() && other.size === content.length && readFileSync(main).equals(content);
}
