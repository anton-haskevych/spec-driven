import type { FileChange, Tip } from "../core/land-on-ref";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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

export function commitChanges(git: Git, base: Tip, changes: readonly FileChange[], message: string): Result<string> {
  const written = changes.flatMap((change) => (change.text === undefined ? [] : [change.text]));
  const blobs = writeBlobs(git, written);
  if (!blobs.ok) return blobs;
  let next = 0;
  const entries = changes.map(({ path, text }) => text === undefined ? withoutPaths([path]) : `100644 blob ${blobs.value[next++]}\t${path}\0`);
  return commitOnto(git, base.kind === "at" ? base.sha : undefined, entries.join(""), message);
}

// One git call for every blob: a board loaded from a file writes hundreds, and a spawn each took seconds.
function writeBlobs(git: Git, texts: readonly string[]): Result<string[]> {
  if (texts.length === 0) return { ok: true, value: [] };
  const dir = mkdtempSync(join(tmpdir(), "spec-record-blobs-"));
  try {
    const paths = texts.map((text, index) => {
      const path = join(dir, String(index));
      writeFileSync(path, text);
      return path;
    });
    const hashed = git.out(["hash-object", "-w", "--stdin-paths"], { stdin: `${paths.join("\n")}\n` });
    if (!hashed.ok) return hashed;
    const ids = hashed.value.split("\n").filter(Boolean);
    return ids.length === texts.length ? { ok: true, value: ids } : { ok: false, reason: `git hash-object wrote ${ids.length} of ${texts.length} blobs` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
