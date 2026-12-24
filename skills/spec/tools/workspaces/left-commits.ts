import { gitFailureReason, type Git } from "../core/git";
import type { Result } from "../core/result";

// The log of a folder goes with it, and with that the last way to a commit that somebody reset away there.

// These lead on from the commit before, or put another version in its place.
const GOES_ON = /^(commit|merge|pull|rebase|cherry-pick|revert|am)\b/;

// The files whose version in such a commit is nowhere else.
export function leftInLog(git: Git, folder: string, timeoutMs: number): Result<string[]> {
  const log = git.run(["-C", folder, "log", "-g", "--format=%H%x00%gs", "HEAD", "--"], { timeoutMs });
  if (log.code !== 0) return failed("its log can't be read", log);
  const steps = log.stdout.split("\n").filter(Boolean).map((line) => line.split("\0"));
  const left = new Set(steps.flatMap(([commit = ""], at) => at > 0 && !GOES_ON.test(steps[at - 1]?.[1] ?? "") ? [commit] : []));
  if (!left.size) return { ok: true, value: [] };
  const versions = (...range: string[]) => git.run(["-C", folder, "-c", "core.quotePath=false", "rev-list", "--ignore-missing", "--objects", "--filter=object:type=blob", "--filter-provided-objects", ...range], { timeoutMs });
  const lost = versions(...left, "--not", "--all");
  if (lost.code !== 0) return failed("the commits in its log can't be read", lost);
  if (!lost.stdout.trim()) return { ok: true, value: [] };
  // Git leaves out only what the newest of the other commits hold. What went on here can have the same version further back.
  const kept = versions("HEAD", "--not", ...left);
  if (kept.code !== 0) return failed("its commits can't be read", kept);
  const known = new Set(kept.stdout.split("\n").map((line) => line.split(" ")[0]));
  const paths = lost.stdout.split("\n").filter((line) => line && !known.has(line.split(" ")[0])).map((line) => line.slice(line.indexOf(" ") + 1));
  return { ok: true, value: [...new Set(paths)] };
}

const failed = (what: string, { code, stderr }: { code: number; stderr: string }): Result<never> => ({ ok: false, reason: `${what}: ${gitFailureReason(stderr) || `exit ${code}`}` });
