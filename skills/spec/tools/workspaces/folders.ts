import { UNCOMMITTED } from "./changes";
import { join } from "node:path";
import { gitFailureReason } from "../core/git";
import { parsePorcelainZ } from "../core/git-status";
import type { Result } from "../core/result";
import type { AsyncRunner, RunResult } from "../core/run";
import { SPEC_NAME, isSpecDocPath, locateSpecFile, specRoots } from "../core/spec-folders";
import type { MergeBase } from "./classify";
import type { FilesChecked } from "./folder-rules";
import type { Workspace } from "./list";

// What a folder holds beside main. Everything follows from the folder and can be read again.
export interface FolderFacts {
  head: string;
  // Main when the merge base was worked out.
  main: string;
  mergeBase: string;
  // The specs its commits touch.
  committed: readonly string[];
  // Absent: nobody read its files since it is at this commit.
  files?: FolderFiles;
}

export interface FolderFiles extends FilesChecked {
  // Uncommitted paths. A new folder is one `dir/` entry.
  edited: readonly string[];
  // The specs they touch.
  specs: readonly string[];
}

export type FilesRead = Pick<FolderFiles, "edited" | "specs">;

const NO_MERGE_BASE_EXIT = 1;
const COMMITTED_SPEC_DOCS = ["docs/specs", ":(glob)*/docs/specs/**"];
export function specPaths(names: readonly string[]): string[] {
  if (!names.length || !names.every(name => SPEC_NAME.test(name))) return COMMITTED_SPEC_DOCS;
  return names.flatMap(name => [`:(top,literal)docs/specs/${name}`, `:(top,glob)*/docs/specs/${name}/**`]);
}

const GIT = ["git", "--no-optional-locks"];

// Takes up to a third of a second in a large repository. The same two commits always have the same answer.
export async function mergeBaseOf(runner: AsyncRunner, { path, head }: Workspace, main: string, known: FolderFacts | undefined): Promise<MergeBase> {
  if (known?.head === head && known.main === main) return { commit: known.mergeBase };
  if (!head) return "unreadable";
  const found = await runner.run(["git", "merge-base", main, head], { cwd: path });
  if (found.code === NO_MERGE_BASE_EXIT) return "none";
  return found.code === 0 ? { commit: found.stdout.trim() } : "unreadable";
}

// A move leaves both of its paths, because the spec it came from changed too.
export async function committedSpecs(runner: AsyncRunner, { path, head }: Workspace, mergeBase: string, known: FolderFacts | undefined, paths = COMMITTED_SPEC_DOCS): Promise<Result<readonly string[]>> {
  if (mergeBase === head) return { ok: true, value: [] };
  if (known?.head === head && known.mergeBase === mergeBase) return { ok: true, value: known.committed };
  const diff = await runner.run([...GIT, "diff", "--name-only", "--no-renames", "-z", mergeBase, head, "--", ...paths], { cwd: path });
  if (diff.code !== 0) return failed("diff", diff);
  return { ok: true, value: specsOf(path, diff.stdout.split("\0").filter(Boolean)) };
}

// Every uncommitted path and the specs among them, from one status.
export async function editedFiles(runner: AsyncRunner, { path }: Pick<Workspace, "path">): Promise<Result<FilesRead>> {
  const status = await runner.run(["git", ...UNCOMMITTED], { cwd: path });
  if (status.code !== 0) return failed("status", status);
  const edited = parsePorcelainZ(status.stdout);
  // A new folder that holds a spec root says nothing about the specs in it.
  const unopened = specRoots(path).filter((root) => edited.some((entry) => entry.endsWith("/") && `${root}/`.startsWith(entry)));
  const inside = await editedSpecs(runner, path, unopened);
  return inside.ok ? { ok: true, value: { edited, specs: [...new Set([...specsOf(path, edited), ...inside.value])].sort() } } : inside;
}

// Only the specs. Naming the roots on disk is twice as fast as the whole folder, and a glob would walk every new directory.
export async function editedSpecs(runner: AsyncRunner, path: string, roots: readonly string[] = specRoots(path)): Promise<Result<string[]>> {
  if (!roots.length) return { ok: true, value: [] };
  const status = await runner.run([...GIT, "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--", ...roots], { cwd: path });
  return status.code === 0 ? { ok: true, value: specsOf(path, parsePorcelainZ(status.stdout)) } : failed("status", status);
}

function specsOf(root: string, paths: readonly string[]): string[] {
  const names = paths.filter(isSpecDocPath).flatMap((path) => locateSpecFile(join(root, path.endsWith("/") ? `${path}*` : path))?.spec.name ?? []);
  return [...new Set(names)].sort();
}

function failed(command: string, { code, stderr }: RunResult): { ok: false; reason: string } {
  return { ok: false, reason: `git ${command} failed: ${gitFailureReason(stderr) || `exit ${code}`}` };
}
