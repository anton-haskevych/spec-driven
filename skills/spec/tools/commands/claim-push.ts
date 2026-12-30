import { gitAt, type Git } from "../core/git";
import type { Runner } from "../core/run";
import { defaultBranch } from "../sync/default-branch";
import type { Hub } from "../hub/open";
import { pushGate } from "../plan/push-gate";
import { seenPulls } from "../pr/seen-pulls";
import { pullOf } from "../publish/branch-rules";
import { pushBranch, SAVE } from "../publish/push";
import { whyItStays } from "../sync/outgoing-commits";

// The branch is on origin from the start. Later commits go there by themselves (sync/send-work.ts), by the same rule: a PR
// that is in review isn't started again.
export function pushAfterTake(projectDir: string, runner: Runner, line: string, { hub, project }: { hub: Hub; project: string }): string {
  const git = gitAt(projectDir, runner);
  const base = defaultBranch(projectDir, runner);
  const branch = git.out(["symbolic-ref", "--short", "-q", "HEAD"]);
  if (!base || !branch.ok || !branch.value || branch.value === base) return line;
  const pulls = seenPulls(hub, project), pull = pulls.ok ? pullOf(pulls.value, branch.value) : undefined;
  if (pull?.state === "MERGED") return `${line}\nclaim: PR #${pull.number} of ${branch.value} is merged. Don't commit here: place the phase again, or tell the user when it has no other branch`;
  if (pull?.state === "OPEN" && !pull.draft) return `${line}\nclaim: PR #${pull.number} of ${branch.value} is in review, so commits don't go there by themselves. Run spec.ts push once, when the work is finished`;
  const gate = pushGate(projectDir, { runner });
  const hold = gate(branch.value, undefined);
  if (hold && !hold.unread && !hold.movedTo) return [line, ...strayCommits(git, branch.value)].join("\n");
  const head = git.out(["rev-parse", "HEAD"]), stays = head.ok ? whyItStays(git, head.value) : undefined;
  if (!head.ok || stays) return `${line}\nclaim: ${branch.value} was not pushed: ${stays ? `${stays.what}. ${stays.wayOut}` : !head.ok && head.reason}`;
  const pushed = pushBranch(git, { defaultBranch: base }, { ...SAVE, gate: () => hold, commit: head.value });
  return pushed.kind === "pushed" ? line : line + "\nclaim: " + branch.value + " is not on origin yet (" + pushed.reason + ")";
}

// A sealed branch isn't saved to: taking its PR over must not restart the checks.
function strayCommits(git: Git, branch: string): string[] {
  const listed = git.out(["rev-list", "--count", `refs/remotes/origin/${branch}..HEAD`]);
  if (listed.ok && listed.value === "0") return [];
  return [`claim: this folder has ${listed.ok ? listed.value : "unknown"} commits that ${branch} on origin lacks, and they are not part of the release. Read them before you push anything: spec.ts push sends them as this PR's own fixes`];
}
