import { basename } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { validClaimSha } from "../claims/remote-documents";
import type { Git } from "../core/git";
import { parsePorcelainZ } from "../core/git-status";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import { runAll, type AsyncRunner, type RunJob } from "../core/run";
import type { TidyHolders } from "../plan/tidy-holders";
import { SCAN_CONCURRENCY } from "../workspaces/changes";
import { loadProtectedWorkspaces } from "../workspaces/list";
import type { ManagedTidyRequest } from "./managed-tidy";

const uncertain = { ok: false, reason: "worktree or branch edits unknown, preserve the frozen files" } as const;

function branches(git: Git, spec: string) {
  const pattern = "refs/heads/feat/" + spec + "*";
  const remote = git.run(["ls-remote", "--heads", "origin", pattern], NETWORK);
  const local = git.run(["for-each-ref", "--format=%(objectname)%09%(refname)", pattern, pattern + "/**"]);
  if (remote.code || remote.stderr || local.code || local.stderr) return;
  const heads = new Map<string, string>();
  for (const [output, prefix] of [[remote.stdout, "origin/"], [local.stdout, ""]] as const) {
    const rows = output.split("\n");
    if (rows.pop() !== "") return;
    for (const row of rows) {
      const [sha, ref] = row.split("\t");
      if (!sha || !validClaimSha(sha) || !ref?.startsWith("refs/heads/feat/" + spec) || row !== sha + "\t" + ref) return;
      const name = prefix + ref.slice("refs/heads/".length);
      if (heads.has(name)) return;
      heads.set(name, sha);
    }
  }
  return heads;
}

export async function managedTidyHolders(git: Git, runner: AsyncRunner, dir: string, { spec, main }: ManagedTidyRequest): Promise<Result<TidyHolders>> {
  const workspaces = loadProtectedWorkspaces(git);
  if (!workspaces.ok) return workspaces;
  const heads = branches(git, spec);
  if (!heads) return uncertain;
  const remote = [...heads].flatMap(([name, sha]) => name.startsWith("origin/") ? [sha] : []);
  if (remote.length && git.run(["fetch", "-q", "--no-write-fetch-head", "--refmap=", "--no-tags", "origin", ...remote], NETWORK).code) return uncertain;

  const held = new Map<string, string[]>();
  function hold(path: string, name: string) {
    held.set(path, [...new Set([...(held.get(path) ?? []), name])]);
  }
  const target = ":(literal)" + dir;
  const jobs: RunJob[] = workspaces.value.flatMap(({ path }) => {
    const options = { cwd: path, env: { GIT_NO_REPLACE_OBJECTS: "1" } };
    return [
      { argv: ["git", "--no-optional-locks", "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--", target], options },
      { argv: ["git", "ls-files", "-v", "-z", "--", target], options },
    ];
  });
  const checks = await runAll(runner, jobs, SCAN_CONCURRENCY);
  if (checks.some((row) => row.code || row.stderr || (row.stdout && !row.stdout.endsWith("\0")))) return uncertain;
  for (const [index, tree] of workspaces.value.entries()) {
    const status = checks[2 * index];
    const indexFlags = checks[2 * index + 1];
    if (!status || !indexFlags) return uncertain;
    const name = "tree " + basename(tree.path);
    for (const path of parsePorcelainZ(status.stdout)) hold(path, name);
    // Lowercase and S flags can hide local edits from status.
    for (const entry of indexFlags.stdout.split("\0").filter(Boolean)) {
      if (!entry.slice(2).startsWith(dir + "/")) return uncertain;
      if (!entry.startsWith("H ")) hold(entry.slice(2), name);
    }
  }
  const sources = [
    ...workspaces.value.map(({ path, head }) => ({ name: "tree " + basename(path), head })),
    ...[...heads].map(([branch, head]) => ({ name: "branch " + branch, head })),
  ];
  for (const { name, head } of sources) {
    const diff = git.run(["diff", "--name-only", "--no-renames", "-z", main + "..." + head, "--", target]);
    if (diff.code || diff.stderr || (diff.stdout && !diff.stdout.endsWith("\0"))) return uncertain;
    for (const path of diff.stdout.split("\0").filter(Boolean)) hold(path, name);
  }
  if (!isDeepStrictEqual(workspaces, loadProtectedWorkspaces(git)) || !isDeepStrictEqual(heads, branches(git, spec))) return uncertain;
  return { ok: true, value: held };
}
