import { gitFailureReason, type Git } from "./git";
import type { Result } from "./result";
import type { RunResult } from "./run";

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
export function fastForward(git: Git, target: string): FastForward {
  const moved = arrive(git, target);
  if (moved.ok || moved.inTheWay.length === 0 || !alreadyAt(git, target, moved.inTheWay)) return moved;
  // These files hold the target's content already, so nobody's edit is in the way. Git moves once they are staged.
  const staged = git.run(["--literal-pathspecs", "add", "-f", "--", ...moved.inTheWay]);
  const again = staged.code === 0 ? arrive(git, target) : moved;
  if (!again.ok) git.run(["--literal-pathspecs", "reset", "-q", "HEAD", "--", ...moved.inTheWay]);
  return again;
}

// Git's own settings can weaken a merge: autostash leaves conflict markers and still succeeds, a squash succeeds without
// moving, and ignored files are overwritten without a word.
function arrive(git: Git, target: string): FastForward {
  const merged = git.run(["merge", "-q", "--ff-only", "--no-autostash", "--no-squash", "--no-overwrite-ignore", target]);
  if (merged.code !== 0) return refused("git merge", merged);
  const head = git.out(["rev-parse", "HEAD"]);
  return head.ok && head.value === target ? { ok: true } : { ok: false, reason: "git merge did not arrive at the new commit", inTheWay: [] };
}

// For a branch without commits of its own, whose `target` isn't ahead of it. A commit, never a branch name: Git would make
// that one the upstream.
export function restartAt(git: Git, branch: string, target: string): FastForward {
  const moved = git.run(["checkout", "-q", "--no-overwrite-ignore", "-B", branch, target, "--"]);
  return moved.code === 0 ? { ok: true } : refused("git checkout", moved);
}

function refused(command: string, { code, stdout, stderr }: RunResult): FastForward {
  const output = `${stdout}\n${stderr}`;
  const inTheWay = output.split("\n").filter((line) => line.startsWith("\t")).map((line) => line.trim());
  return { ok: false, reason: `${command} failed: ${gitFailureReason(output) || `exit ${code}`}`, inTheWay };
}

// Read without touching the index. A path whose staged version is neither HEAD's nor absent holds work of its own.
function alreadyAt(git: Git, target: string, paths: readonly string[]): boolean {
  const staged = git.run(["--literal-pathspecs", "diff", "--cached", "--name-only", "-z", "HEAD", "--", ...paths]);
  if (staged.code !== 0 || staged.stdout) return false;
  const wanted = git.run(["--literal-pathspecs", "ls-tree", "-z", target, "--", ...paths]);
  const blobs = new Map(wanted.stdout.split("\0").filter(Boolean).map((entry) => {
    const [meta = "", path = ""] = entry.split("\t");
    return [path, meta.split(" ")[2]] as const;
  }));
  if (wanted.code !== 0 || paths.some((path) => !blobs.has(path))) return false;
  const here = git.out(["hash-object", "--stdin-paths"], { stdin: paths.map((path) => path + "\n").join("") });
  return here.ok && here.value === paths.map((path) => blobs.get(path)).join("\n");
}
