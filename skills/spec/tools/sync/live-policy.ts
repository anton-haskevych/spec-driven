import { fullCommit } from "../core/commit";
import { runsFromSource } from "../core/from-source";
import { gitAt, type Git } from "../core/git";
import { networkGit } from "../core/remote-git";
import { NETWORK } from "../core/remote-push";
import { allowedStatuses } from "../core/taxonomy";
import type { Hub } from "../hub/open";
import { documentsAt } from "../mainline/main-documents";
import { gitMergeEvidence } from "../plan/merge-proof";
import { publishedSettings } from "../playbook/settings";
import { releaseGitHub } from "../pr/release-github";
import { confirmedRecord } from "../record/confirmed";
import type { RecordPort } from "../record/ref";
import type { Clone } from "./main-folder";
import { publishable } from "./publish-live";
import { settleLive } from "./settle-live";

interface Main { name: string; tip: string }

export function stillPublished(git: Git, main: Main): boolean {
  const listed = networkGit(git).out(["ls-remote", "--symref", "origin", "HEAD"], NETWORK);
  return listed.ok && listed.value === `ref: refs/heads/${main.name}\tHEAD\n${main.tip}\tHEAD`;
}

export function changedPaths(git: Git, sha: string): string[] | undefined {
  if (!fullCommit(sha)) return;
  const result = git.run(["--no-replace-objects", "diff", "--name-only", "--no-renames", "-z", sha + "^1", sha, "--"]);
  const paths = result.stdout.split("\0");
  if (result.code || result.stderr || paths.pop() !== "" || paths.some(path => !path || path.includes("\ufffd"))) return;
  return paths;
}

export async function settlePublished(hub: Hub, project: string, clone: Clone, record: RecordPort, main: Main, at: number, now: () => number) {
  const { cwd, runner, network } = clone;
  const git = gitAt(cwd, runner);
  const view = confirmedRecord(hub, project);
  if (!view.ok) return view.reason;
  const docs = documentsAt(git, main.tip);
  if (!docs.ok) return docs.reason;
  const ancestor = (a: string, b: string) => git.run(["--no-replace-objects", "merge-base", "--is-ancestor", a, b]).code === 0;
  return settleLive({
    hub, project, record, at, now, source: runsFromSource(), view: view.value,
    evidence: gitMergeEvidence(git, main.name, true),
    policy: publishedSettings(docs.value), github: releaseGitHub(cwd, project, main.name, network),
    paths: sha => ancestor(sha, main.tip) ? changedPaths(git, sha) : undefined,
    contains: (sha, next) => ancestor(sha, next) && ancestor(next, main.tip),
    current: () => publishable(hub, project, allowedStatuses(cwd), docs.value.specs()),
    published: () => stillPublished(git, main),
  });
}
