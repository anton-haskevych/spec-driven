import type { Git } from "../core/git";
import type { Result } from "../core/result";
import type { MergeEvidence } from "../plan/delivery-history";

// Where the next integration branch starts. A squash leaves the shipped commits outside main, and a lane that holds some
// of them would merge main against a base from before the release: conflicts, or removed code coming back in silence.
// So the branch starts at main's exact content, with main and the shipped head as parents.
export function joinRelease(git: Git, main: string, shipped: { spec: string; number: number; head: string }, evidence: Pick<MergeEvidence, "inHead">): Result<string> {
  const { spec, number, head } = shipped;
  if (evidence.inHead(head, { number, head }) !== "yes") return { ok: false, reason: `cannot fetch what PR #${number} shipped (${head.slice(0, 7)}). Run it again` };
  if (git.run(["--no-replace-objects", "merge-base", "--is-ancestor", head, main]).code === 0) return { ok: true, value: main };
  return git.out(["--no-replace-objects", "commit-tree", `${main}^{tree}`, "-p", main, "-p", head, "-m", `Continue ${spec} after PR #${number}`]);
}
