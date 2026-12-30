import { counted } from "../core/counted";
import { gitAt, type Git } from "../core/git";
import type { LocalWords } from "../core/local-verbs";
import { mergeTree } from "../core/merge-tree";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { diskReader, type ReadSpecFile } from "../core/spec-docs";
import type { Pin } from "../publish/snapshot";

export interface BranchDocuments {
  // Absent: this folder's own documents are the ones to use.
  read?: ReadSpecFile;
  note: string;
  // The published commit they come from.
  tip?: string;
}

// The spec's documents as they are once this folder and the branch being continued are put together. Only one of the
// two can be wrong: main may hold a newer review, the branch newer notes. Nothing is checked out, and what this folder
// holds unsaved, or changed on both sides, is read from here and named.
export function branchDocuments(specDir: string, branch: string, published: Pin, runner: Runner): BranchDocuments | undefined {
  const origin = `origin/${branch}`;
  const unknown = (reason: string) => ({ note: `Spec documents: from this folder. Newer ones on ${origin} could not be read (${reason}).` });
  if (!published.ok) return published.absent ? undefined : unknown(published.reason);
  const git = gitAt(specDir, runner);
  const merged = mergeTree(git, "HEAD", published.value);
  if (merged.kind === "failed") return unknown(merged.reason);
  const { tree } = merged;
  const different = paths(git, ["diff", "--name-only", "--no-renames", "--relative", "-z", "HEAD", tree, "--", "."]);
  if (!different.ok) return unknown(different.reason);
  if (different.value.length === 0) return undefined;
  const own = changedHere(git, merged.kind === "conflict" ? merged.paths : []);
  if (!own.ok) return unknown(own.reason);
  const kept = different.value.filter((path) => own.value.has(path));
  const newer = new Set(different.value.filter((path) => !own.value.has(path)));
  const notes = [
    newer.size > 0 && `Spec documents: ${named([...newer])} ${newer.size === 1 ? "is" : "are"} newer on ${origin} than in this folder. This pack shows the newer text. For one it only links, run \`git -C ${specDir} show ${tree}:./<file>\`, or read it after the folder is placed.`,
    kept.length > 0 && `Changed here and on ${origin}, shown as in this folder: ${kept.join(", ")}.`,
  ];
  const disk = diskReader(specDir);
  const read: ReadSpecFile = (path) => {
    if (!newer.has(path)) return disk(path);
    const shown = git.run(["show", `${tree}:./${path}`]);
    return shown.code === 0 ? shown.stdout : undefined;
  };
  return { ...(newer.size > 0 && { read, tip: published.value }), note: notes.filter(Boolean).join("\n") };
}

// Research and reviews are records of a day. A reader needs to know which of the working documents changed.
const RECORDS = /^(?:research|reviews)\//;

function named(files: readonly string[]): string {
  const working = files.filter((file) => !RECORDS.test(file));
  const records = files.length - working.length;
  return [...working, ...(records > 0 ? [counted(records, "research or review note")] : [])].join(", ");
}

function changedHere(git: Git, conflicts: readonly string[]): Result<Set<string>> {
  const edited = paths(git, ["diff", "--name-only", "--no-renames", "--relative", "-z", "HEAD", "--", "."]);
  if (!edited.ok) return edited;
  const added = paths(git, ["ls-files", "--others", "--exclude-standard", "-z", "--", "."]);
  if (!added.ok) return added;
  const prefix = git.out(["rev-parse", "--show-prefix"]);
  if (!prefix.ok) return prefix;
  const inSpec = conflicts.filter((path) => path.startsWith(prefix.value)).map((path) => path.slice(prefix.value.length));
  return { ok: true, value: new Set([...edited.value, ...added.value, ...inSpec]) };
}

function paths(git: Git, args: LocalWords): Result<string[]> {
  const listed = git.out(args);
  return listed.ok ? { ok: true, value: listed.value.split("\0").filter(Boolean) } : listed;
}
