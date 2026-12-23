import { isDeepStrictEqual } from "node:util";
import { fullCommit } from "../../core/commit";
import type { Git } from "../../core/git";
import { isSpecDocPath } from "../../core/spec-folders";
import { terminalWord } from "../../launch/request";
import { SETTINGS_FILE } from "../../playbook/settings";
import { progressRevision, type ProgressHistory } from "./file-progress";

export interface FileHistory {
  main: string;
  board: string | null;
  commits: { sha: string; files: string[] }[];
  published?: string;
  progress?: ProgressHistory;
}

export function fileCommits(git: Git, base: string, head: string, note?: string, progress?: ProgressHistory): FileHistory["commits"] | undefined {
  if (!fullCommit(base) || !fullCommit(head)) return;
  if (progress && (!note || !progress.revisions.length)) return;
  if (base === head && note === undefined) return [];
  const list = git.out(["--no-replace-objects", "rev-list", "--reverse", "--max-count=101", base + ".." + head, "--"]);
  if (!list.ok) return;
  const ids = list.value.split("\n");
  if (ids.length > 100 || ids.at(-1) !== head) return;
  const commits: FileHistory["commits"] = [];
  let revision = -1;
  let parent = base;
  for (const sha of ids) {
    if (!fullCommit(sha)) return;
    const raw = git.run(["--no-replace-objects", "cat-file", "commit", sha]);
    const parents = raw.stdout.split("\n\n", 1)[0]?.split("\n").filter(line => line.startsWith("parent "));
    if (raw.code || raw.stderr || !isDeepStrictEqual(parents, ["parent " + parent])) return;
    const diff = git.run(["--no-replace-objects", "diff", "--no-renames", "--name-only", "-z", parent, sha, "--"]);
    const files = diff.stdout.split("\0");
    if (diff.code || diff.stderr || files.pop() !== "" || !files.length || files.some(path =>
      !terminalWord(path) || path.includes("\uFFFD") || path === SETTINGS_FILE)) return;
    if (note !== undefined && sha === head) {
      if (!isDeepStrictEqual(files, [note])) return;
    } else if (files.some(isSpecDocPath)) {
      if (!progress || !files.includes(progress.phase) || !files.every(file => file === progress.phase || file === progress.overview)) return;
      const next = progressRevision(git, sha, progress);
      if (next <= revision) return;
      revision = next;
    }
    commits.push({ sha, files });
    parent = sha;
  }
  return !progress || revision === progress.revisions.length - 1 ? commits : undefined;
}

