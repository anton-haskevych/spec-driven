import { lstatSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { Git } from "../core/git";

export const UNSAFE = "planning paths must be local files and directories without links";
const LOCAL_OBJECTS = { env: { GIT_NO_LAZY_FETCH: "1" } };

function visiblePrepIndex(git: Git, files: string[]): Set<string> | undefined {
  const index = git.run(["--no-optional-locks", "ls-files", "--cached", "-v", "-z", "--", ...files], LOCAL_OBJECTS);
  const entries = index.stdout.split("\0");
  if (index.code || index.stderr || entries.pop() !== "") return;
  if (entries.every((row) => row.startsWith("H ") && row.length > 2)) return new Set(entries);
}

function missingPrepDirectory(root: string, path: string): string | undefined {
  let dir = "";
  for (const part of path.split("/")) {
    dir = join(dir, part);
    const info = lstatSync(join(root, dir), { throwIfNoEntry: false });
    if (!info) return dir;
    if (!info.isDirectory()) throw Error(UNSAFE);
  }
}

function cleanEvidence(git: Git, path: string, files: string[]): boolean {
  const top = git.run(["rev-parse", "--show-toplevel"], LOCAL_OBJECTS);
  const root = top.stdout.replace(/\n$/, "");
  if (top.code || top.stderr || !isAbsolute(root)) return false;
  try {
    if (!lstatSync(root).isDirectory()) return false;
    // Git warns on paths below a missing directory, but skipping status would hide staged deletions.
    const missing = missingPrepDirectory(root, path);
    const paths = missing ? [missing] : files;
    const status = git.run(["--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=all", "--ignored", "--", ...paths], LOCAL_OBJECTS);
    return !status.code && !status.stderr && !status.stdout && missingPrepDirectory(root, path) === missing;
  } catch {
    return false;
  }
}

export function prepRefusal(original: Git, pilot: Git, path: string, mode: "prep" | "create", prepHead = "HEAD"): string | undefined {
  const evidence = ["product-brief.md", "seed.md", "research"].map((name) => join(path, name));
  const files = [join(path, "CLAUDE.md"), ...evidence];
  const blocked = "Cannot verify prep from the original checkout. Preserve both copies and stop before edits.";
  const existing = visiblePrepIndex(original, files);
  if (!existing || !cleanEvidence(original, path, files)) return blocked;
  const current = visiblePrepIndex(pilot, files);
  if (!current || (mode === "create" && !cleanEvidence(pilot, path, evidence))) {
    return "preserve the committed prep evidence. Finish prep before create.";
  }
  if (!existing.size) return;
  for (const file of existing) if (!current.has(file)) return blocked;
  const last = original.out(["log", "-1", "--format=%H", "--", ...files], LOCAL_OBJECTS);
  if (!last.ok || !last.value || !pilot.out(["merge-base", "--is-ancestor", last.value, prepHead], LOCAL_OBJECTS).ok) return blocked;
  // Compare commits because the index can already contain the approved draft stub.
  if (!pilot.out(["diff", "--quiet", "--no-renames", "--diff-filter=a", last.value, prepHead, "--", ...files], LOCAL_OBJECTS).ok) return blocked;
}
