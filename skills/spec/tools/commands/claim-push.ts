import { gitAt, type Git } from "../core/git";
import { defaultBranch, type Runner } from "../core/run";
import { parseJson } from "../core/json";
import { isRecord } from "../core/frontmatter";
import { pushGate } from "../plan/push-gate";
import { laneOf, type SpecLayout } from "../pr/groups";
import { pushBranch, SAVE } from "../publish/push";
import { standardPush } from "./push";

export function pushAfterTake(projectDir: string, runner: Runner, line: string, initial?: SpecLayout): string {
  const git = gitAt(projectDir, runner);
  const base = defaultBranch(projectDir, runner);
  const branch = git.out(["symbolic-ref", "--short", "-q", "HEAD"]);
  if (!base || !branch.ok || !branch.value || branch.value === base) return line;
  if (initial && !laneOf(initial, branch.value))
    return line + "\n" + initialPublication(projectDir, runner, git, branch.value);
  const gate = pushGate(projectDir, { runner });
  const hold = gate(branch.value);
  if (hold && !hold.unread && !hold.movedTo) return [line, ...strayCommits(git, branch.value)].join("\n");
  const pushed = pushBranch(git, { defaultBranch: base }, { ...SAVE, gate: () => hold });
  return pushed.kind === "pushed" ? line : line + "\nclaim: " + branch.value + " is not on origin yet (" + pushed.reason + ")";
}

// A sealed branch isn't saved to: taking its PR over must not restart the checks.
function strayCommits(git: Git, branch: string): string[] {
  const listed = git.out(["rev-list", "--count", `refs/remotes/origin/${branch}..HEAD`]);
  if (listed.ok && listed.value === "0") return [];
  return [`claim: this folder has ${listed.ok ? listed.value : "unknown"} commits that ${branch} on origin lacks, and they are not part of the release. Read them before you push anything: spec.ts push sends them as this PR's own fixes`];
}

function initialPublication(root: string, runner: Runner, git: Git, branch: string) {
  const head = git.out(["rev-parse", "HEAD"]);
  const destination = git.out(["remote", "get-url", "--push", "--all", "origin"]);
  if (!head.ok || !destination.ok) return "push: cannot confirm HEAD and origin. Use the normal push decision.";
  const lookup = runner.run(["gh", "pr", "view", branch, "--json", "state,isDraft"], { cwd: root });
  if (lookup.code === 0) {
    const pr = parseJson(lookup.stdout);
    if (isRecord(pr) && (pr.state === "MERGED" || pr.state === "CLOSED")) return "Stop: PR group finished. Do not commit.";
    if (!isRecord(pr) || pr.state !== "OPEN" || typeof pr.isDraft !== "boolean") return "Stop: cannot verify PR policy.";
    if (!pr.isDraft) return "Ready PR: defer push until the end of the chunk.";
  }
  function changed() {
    const current = git.out(["symbolic-ref", "--short", "-q", "HEAD"]);
    const commit = git.out(["rev-parse", "HEAD"]);
    const remote = git.out(["remote", "get-url", "--push", "--all", "origin"]);
    if (!current.ok || current.value !== branch || !commit.ok || !head.ok || commit.value !== head.value
      || !remote.ok || !destination.ok || remote.value !== destination.value)
      return "checkout or destination changed. Recheck publication before continuing.";
  }
  const { pushed, report } = standardPush(root, runner, changed);
  const mismatch = changed();
  if (mismatch) return report + "\nStop: " + mismatch;
  const policy = "Initial push policy: push after each commit. ";
  return policy + (pushed
    ? "Standard push completed for origin/" + branch + " at " + head.value
    : "Initial publication unconfirmed. Keep the claim and follow normal push failure guidance.\n" + report);
}
