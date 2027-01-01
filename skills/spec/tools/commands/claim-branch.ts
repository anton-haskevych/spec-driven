import { provenIn } from "../core/contains-commit";
import { gitAt, type Git } from "../core/git";
import type { Runner } from "../core/run";
import type { Hub } from "../hub/open";
import { knownDefaultBranch } from "../mainline/default-branch";
import { pushGateOn } from "../plan/push-hold";
import type { AfterMerge } from "../pr/after-merge";
import { pullsOfBranch } from "../pr/seen-pulls";
import { pullOf } from "../publish/branch-rules";
import type { RecordView } from "../record/view";

// Commits go to origin by themselves, once a turn ended (sync/send-work.ts). Whoever takes a phase hears here when those of
// this branch won't.
export function aboutTheBranch(projectDir: string, runner: Runner, line: string, { hub, project, view, afterMerge }: { hub: Hub; project: string; view: RecordView | undefined; afterMerge(branch: string): AfterMerge }): string {
  const git = gitAt(projectDir, runner);
  const base = knownDefaultBranch(git), branch = git.out(["symbolic-ref", "--short", "-q", "HEAD"]);
  if (!base || !branch.ok || !branch.value || branch.value === base) return line;
  pushToItself(git, branch.value);
  const pulls = pullsOfBranch(hub, project, branch.value), pull = pulls.ok ? pullOf(pulls.value, base, (merge) => provenIn(git, "HEAD", merge)) : undefined;
  if (pull?.state === "MERGED") return `${line}\nclaim: PR #${pull.number} of ${branch.value} is merged. ${onwardFrom(afterMerge(branch.value), base)}`;
  if (pull?.state === "OPEN" && !pull.draft) return `${line}\nclaim: PR #${pull.number} of ${branch.value} is in review, so commits don't go there by themselves. Run spec.ts push once, when the work is finished`;
  const hold = view && pushGateOn(view)(branch.value);
  return hold && !hold.movedTo ? [line, ...strayCommits(git, branch.value)].join("\n") : line;
}

function onwardFrom(after: AfterMerge, base: string): string {
  switch (after.kind) {
    case "starts again": return `Place the phase again before you go on. The branch starts again from ${base}, and your commits come along`;
    case "next crew branch": return "Don't commit here: the crew goes on with its next branch";
    case "elsewhere": return `Don't commit here: this work goes on at ${after.branch}`;
    case "over": return "Don't commit here";
  }
}

// A new branch can still follow main, and a bare `git push` in this folder would go there.
function pushToItself(git: Git, branch: string): void {
  const follows = git.out(["config", "--get", `branch.${branch}.merge`]);
  if (follows.ok && follows.value === `refs/heads/${branch}`) return;
  git.run(["config", `branch.${branch}.remote`, "origin"]);
  git.run(["config", `branch.${branch}.merge`, `refs/heads/${branch}`]);
}

// A sealed branch isn't saved to: taking its PR over must not restart the checks.
function strayCommits(git: Git, branch: string): string[] {
  const listed = git.out(["rev-list", "--count", `refs/remotes/origin/${branch}..HEAD`]);
  if (listed.ok && listed.value === "0") return [];
  return [`claim: this folder has ${listed.ok ? listed.value : "unknown"} commits that ${branch} on origin lacks, and they are not part of the release. Read them before you push anything: spec.ts push sends them as this PR's own fixes`];
}
