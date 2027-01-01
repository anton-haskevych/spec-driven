import { fullCommit } from "../core/commit";
import { pinDefault } from "../publish/snapshot";
import { contains } from "../core/contains-commit";
import type { Git } from "../core/git";
import { mergeTree } from "../core/merge-tree";
import type { Result } from "../core/result";
import { isSpecDocPath } from "../core/spec-folders";
import type { BranchCommit, DroppedChange } from "./rules/branch-changes";

export interface Candidate {
  commits: BranchCommit[];
  differs: ReadonlySet<string>;
  unexplained: string[];
  dropped: DroppedChange[];
}

// Everything a merge of `head` would bring to `base`. `delivered` are heads of merged PRs: what they held is history,
// but a path that differs all the same still needs a commit that explains it.
export function readCandidate(git: Git, base: string, head: string, delivered: readonly string[]): Result<Candidate> {
  const merged = mergeTree(git, base, head);
  if (merged.kind === "failed") return { ok: false, reason: merged.reason };
  if (merged.kind === "conflict") return { ok: false, reason: `it conflicts with the default branch in ${merged.paths.join(", ")}; merge the default branch in first` };
  const differs = changedPaths(git, base, merged.tree);
  const commits = differs.ok ? readCommits(git, [head, `^${base}`, ...delivered.map((sha) => `^${sha}`)]) : differs;
  if (!differs.ok || !commits.ok) return differs.ok ? (commits as { ok: false; reason: string }) : differs;
  const wanted = new Set(differs.value);
  const explained = new Set(commits.value.flatMap(({ paths }) => paths));
  return { ok: true, value: { commits: commits.value, differs: wanted, unexplained: differs.value.filter((path) => !explained.has(path)), dropped: droppedBy(commits.value, wanted) } };
}

// A merge can throw a change away while its commit stays an ancestor.
function droppedBy(commits: readonly BranchCommit[], differs: ReadonlySet<string>): DroppedChange[] {
  const edited = new Set(commits.filter(({ parents }) => parents.length < 2).flatMap(({ paths }) => paths));
  // Newest first: the last merge that settled a path answers for it, not an older one that resolved it well.
  const settled = new Set<string>();
  return commits.filter(({ parents }) => parents.length > 1).flatMap(({ id, paths }) => {
    const dropped = paths.filter((path) => edited.has(path) && !differs.has(path) && !settled.has(path) && !isSpecDocPath(path));
    for (const path of dropped) settled.add(path);
    return dropped.length > 0 ? [{ merge: id, paths: dropped }] : [];
  });
}

function readCommits(git: Git, range: readonly string[]): Result<BranchCommit[]> {
  const listed = git.out(["--no-replace-objects", "rev-list", "--topo-order", "--parents", ...range]);
  if (!listed.ok) return listed;
  const rows = listed.value.split("\n").filter(Boolean).map((line) => line.split(" "));
  const plain = editedPaths(git, rows.filter((row) => row.length < 3).map(([id = ""]) => id));
  if (!plain.ok) return plain;
  const commits: BranchCommit[] = [];
  for (const [id = "", ...parents] of rows) {
    const paths = parents.length < 2 ? { ok: true as const, value: plain.value.get(id) ?? [] } : resolvedPaths(git, id, parents);
    if (!paths.ok) return paths;
    commits.push({ id, parents, paths: paths.value });
  }
  return { ok: true, value: commits };
}

// What the author of a merge changed beyond what Git does by itself.
function resolvedPaths(git: Git, id: string, [ours = "", theirs = "", more]: readonly string[]): Result<string[]> {
  if (more) return { ok: false, reason: `merge ${id.slice(0, 7)} has more than two parents` };
  const replayed = mergeTree(git, ours, theirs);
  return replayed.kind === "failed" ? { ok: false, reason: replayed.reason } : changedPaths(git, replayed.tree, id);
}

function changedPaths(git: Git, from: string, to: string): Result<string[]> {
  const diff = git.run(["--no-replace-objects", "diff-tree", "-r", "-z", "--no-renames", "--name-only", from, to]);
  if (diff.code !== 0) return { ok: false, reason: `can't compare ${from.slice(0, 7)} with ${to.slice(0, 7)}` };
  return { ok: true, value: diff.stdout.split("\0").filter(Boolean) };
}

// `--raw -z` prints a commit id, then for each file a field starting with ":" and its path, so a path can't pass for an id.
function editedPaths(git: Git, ids: readonly string[]): Result<Map<string, string[]>> {
  const found = new Map<string, string[]>();
  if (ids.length === 0) return { ok: true, value: found };
  const diff = git.run(["--no-replace-objects", "diff-tree", "--stdin", "--root", "-r", "-z", "--raw", "--no-renames"], { stdin: `${ids.join("\n")}\n` });
  if (diff.code !== 0) return { ok: false, reason: "can't read the changes of the branch's commits" };
  let paths: string[] = [];
  const fields = diff.stdout.split("\0");
  for (let at = 0; at < fields.length; at += 1) {
    const field = fields[at] ?? "";
    if (field.startsWith(":")) paths.push(fields[(at += 1)] ?? "");
    else if (field) found.set(field.trim(), (paths = []));
  }
  return { ok: true, value: found };
}

// Full ids, all of them on the branch as origin has it. A range follows the branch's own line.
export function commitsOn(git: Git, branch: string, named: string): string[] | string {
  const fetched = pinDefault(git, branch);
  if (!fetched.ok) return `can't read ${branch} (${fetched.reason})`;
  const listed = git.out(named.includes("..") ? ["rev-list", "--first-parent", named] : ["rev-parse", "--verify", "-q", `${named}^{commit}`]);
  const commits = listed.ok ? listed.value.split("\n").filter(Boolean) : [];
  const stray = commits.find((commit) => !fullCommit(commit) || contains(git, fetched.value, commit) !== true);
  return commits.length === 0 || stray ? `${stray ?? named} is not on ${branch}` : commits;
}
