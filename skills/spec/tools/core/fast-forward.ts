import { gitFailureReason, type Git } from "./git";
import type { Result } from "./result";

export interface Distance {
  ahead: number;
  behind: number;
}

export function distanceFrom(git: Git, commit: string, published: string): Result<Distance> {
  const counted = git.out(["rev-list", "--left-right", "--count", `${commit}...${published}`, "--"]);
  if (!counted.ok) return counted;
  const [ahead, behind] = counted.value.split("\t").map(Number);
  return { ok: true, value: { ahead: ahead ?? 0, behind: behind ?? 0 } };
}

export type FastForward = { ok: true } | { ok: false; reason: string; inTheWay: string[] };

// The one way to move the branch that is open in a folder. It either arrives at exactly `target` or changes nothing.
// Git's own settings can weaken that: autostash leaves conflict markers and still succeeds, a squash succeeds without
// moving, and ignored files are overwritten without a word.
export function fastForward(git: Git, target: string): FastForward {
  const merged = git.run(["merge", "-q", "--ff-only", "--no-autostash", "--no-squash", "--no-overwrite-ignore", target]);
  if (merged.code !== 0) {
    const output = `${merged.stdout}\n${merged.stderr}`;
    const inTheWay = output.split("\n").filter((line) => line.startsWith("\t")).map((line) => line.trim());
    return { ok: false, reason: `git merge failed: ${gitFailureReason(output) || `exit ${merged.code}`}`, inTheWay };
  }
  const head = git.out(["rev-parse", "HEAD"]);
  return head.ok && head.value === target ? { ok: true } : { ok: false, reason: "git merge did not arrive at the new commit", inTheWay: [] };
}
