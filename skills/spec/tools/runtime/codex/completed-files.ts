import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import type { PickupTarget } from "../../commands/managed-pickup-plan";
import { fullCommit } from "../../core/commit";
import type { Git } from "../../core/git";
import { phaseInFlightFile } from "../../core/in-flight";
import { isSpecDocPath, resolveSpec } from "../../core/spec-folders";
import type { HandoffHistory } from "../handoff-history";
import type { originalProof } from "./entry-recovery";
import { fileProgress } from "./file-progress";
import { fileCommits } from "./shared-handoff-scope";

interface Publication {
  target: PickupTarget;
  entry: NonNullable<ReturnType<typeof originalProof>>;
  note: string;
  head: string;
  main: string;
  approvedMain: string;
}

function noteAt(git: Git, sha: string, path: string) {
  const file = git.out(["--no-replace-objects", "--literal-pathspecs", "ls-tree", sha, "--", path]);
  if (!file.ok || !file.value.startsWith("100644 blob ")) return;
  const blob = git.run(["--no-replace-objects", "cat-file", "blob", sha + ":" + path]);
  if (!blob.code && !blob.stderr && !blob.stdout.includes("\uFFFD")) return blob.stdout;
}

function scopedChanges(git: Git, base: string, sha: string, paths: Set<string>) {
  const diff = git.run(["--no-replace-objects", "diff", "--no-renames", "--name-only", "-z", base, sha, "--"]);
  const changed = diff.stdout.split("\0");
  return !diff.code && !diff.stderr && changed.pop() === "" && changed.length > 0 && changed.every(path => paths.has(path));
}

function published(git: Git, release: Publication, paths: Set<string>) {
  const { head, main, approvedMain, target } = release;
  if (target.docs === "branch") return main === approvedMain;
  if (!git.out(["--no-replace-objects", "--literal-pathspecs", "diff", "--quiet", head, main, "--", ...paths]).ok) return false;
  if (main === approvedMain) return true;
  const parents = git.out(["--no-replace-objects", "show", "-s", "--format=%P", main]);
  if (!parents.ok) return false;
  const [first, snapshot, extra] = parents.value.split(" ");
  if (first !== approvedMain || !snapshot || !fullCommit(snapshot) || extra !== undefined) return false;
  const base = git.out(["--no-replace-objects", "show", "-s", "--format=%P", snapshot]);
  return base.ok && fullCommit(base.value) && git.out(["--no-replace-objects", "merge-base", "--is-ancestor", base.value, first]).ok
    && scopedChanges(git, base.value, snapshot, paths) && scopedChanges(git, first, main, paths);
}

export function completedFiles(git: Git, cwd: string, history: Pick<HandoffHistory, "entry" | "ticks" | "claude">, release: Publication) {
  return !!verifiedFiles(git, cwd, history, release);
}

export function verifiedFiles(git: Git, cwd: string, history: Pick<HandoffHistory, "entry" | "ticks" | "claude">, release: Publication,
  successor?: { pickup: string; note: string }) {
  const { target, entry, note, head } = release;
  const folder = resolveSpec(cwd, target.spec);
  if (typeof folder === "string" || realpathSync(folder.dir) !== folder.dir) return false;
  const file = join(folder.dir, phaseInFlightFile(target.phase));
  const path = relative(cwd, file);
  if (!isSpecDocPath(path) || !lstatSync(file).isFile() || realpathSync(file) !== file
    || readFileSync(file, "utf8") !== (successor?.note ?? note) || noteAt(git, head, path) !== note
    || (successor && noteAt(git, successor.pickup, path) !== note)) return false;
  const progress = fileProgress(git, cwd, target, history.entry, entry.receipt);
  if (!progress || history.ticks !== !!progress.history) return false;
  const commits = fileCommits(git, target.head, head, path, progress.history);
  if (!commits || (history.claude && commits.length < 2)) return false;
  const previous = target.fresh ? undefined : noteAt(git, target.head, path);
  if ((!target.fresh && previous === undefined) || previous === note
    || !entry.proof.matchesPickup(progress.pointer, progress.original, previous)) return false;
  const paths = new Set([path]);
  if (progress.history) {
    paths.add(progress.history.phase);
    paths.add(progress.history.overview);
  }
  return published(git, release, paths) && progress.valid() && entry.current() && { commits, path };
}
