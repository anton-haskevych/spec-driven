import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitFailureReason, type Git } from "../core/git";
import type { Result } from "../core/result";

// The entries of these files in a commit, ready for `commitOnto`. Without a path `git ls-tree` prints everything.
export function entriesAt(git: Git, commit: string, paths: readonly string[]): Result<string> {
  if (paths.length === 0) return { ok: true, value: "" };
  const entries = git.run(["--literal-pathspecs", "ls-tree", "-z", commit, "--", ...paths]);
  return entries.code === 0 ? { ok: true, value: entries.stdout } : { ok: false, reason: `git ls-tree failed: ${gitFailureReason(entries.stderr)}` };
}

// Mode 0 takes a path out of the index.
export const withoutPaths = (paths: readonly string[]): string => paths.map((path) => `0 ${"0".repeat(40)}\t${path}\0`).join("");

// `indexInfo` is `git update-index -z --index-info` input (what `git ls-tree -z` prints). A scratch index
// keeps the checkout's index and working tree untouched. No base: a first commit, starting from an empty tree.
export function commitOnto(git: Git, base: string | undefined, indexInfo: string, message: string): Result<string> {
  const scratch = mkdtempSync(join(tmpdir(), "spec-commit-"));
  const env = { GIT_INDEX_FILE: join(scratch, "index") };
  try {
    const read = git.out(base ? ["read-tree", base] : ["read-tree", "--empty"], { env });
    if (!read.ok) return read;
    const staged = git.out(["update-index", "-z", "--index-info"], { env, stdin: indexInfo });
    if (!staged.ok) return staged;
    const tree = git.out(["write-tree"], { env });
    if (!tree.ok) return tree;
    return git.out(["commit-tree", tree.value, ...(base ? ["-p", base] : []), "-m", message]);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
