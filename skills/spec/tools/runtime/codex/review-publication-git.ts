import { commitOnto } from "../../publish/commit-onto";
import { SNAPSHOT_SUBJECT } from "../../publish/snapshot";
import { fullCommit } from "../../core/commit";
import type { Git } from "../../core/git";
import { NETWORK, pushOutcome } from "../../core/remote-push";

export function reviewSnapshotMatches(git: Git, p: { head: string; main: string }, reviewedAt: string, publishedAt: string) {
  const parent = git.out(["rev-parse", "--verify", publishedAt + "^2"]);
  if (!parent.ok || !fullCommit(parent.value)) return false;
  const diff = (from: string, to: string) => git.run(["diff", "--no-renames", "--raw", "--no-abbrev", "-z", from, to, "--"]);
  const expected = diff(p.head, reviewedAt);
  if (expected.code || expected.stderr || !expected.stdout) return false;
  for (const [commit, parents] of [[publishedAt, p.main + " " + parent.value], [parent.value, p.main]] as const) {
    const lineage = git.out(["rev-list", "--parents", "-1", commit]);
    const changes = diff(p.main, commit);
    if (!lineage.ok || lineage.value !== commit + " " + parents || changes.code || changes.stderr
      || changes.stdout !== expected.stdout) return false;
  }
  return true;
}

export function pushReview(git: Git, origin: string, destination: string, base: string, publishedAt: string) {
  try {
    const sent = git.run(["push", "--porcelain", "--atomic", "--no-follow-tags", "--recurse-submodules=no",
      "--force-with-lease=" + destination + ":" + base, origin, publishedAt + ":" + destination], NETWORK);
    return !sent.code && pushOutcome(sent, destination, "refused").kind === "pushed";
  } catch { return false; }
}

// A managed plan on main has its own two-parent snapshot. The local review
// descends from the source plan, so project only the verified documents onto that tip.
export function findingsSnapshot(git: Git, main: string, reviewedAt: string, path: string, edits: string[] = []) {
  if (!fullCommit(main) || !fullCommit(reviewedAt)) return;
  const entry = git.run(["--literal-pathspecs", "ls-tree", "-z", reviewedAt, "--", path, ...edits]);
  if (entry.code || entry.stderr || !entry.stdout.startsWith("100644 blob ")) return;
  const child = commitOnto(git, main, entry.stdout, SNAPSHOT_SUBJECT + " " + path);
  if (!child.ok) return;
  const tree = git.out(["rev-parse", child.value + "^{tree}"]);
  if (!tree.ok) return;
  const merged = git.out(["commit-tree", tree.value, "-p", main, "-p", child.value, "-m", "docs(spec): publish " + path]);
  if (merged.ok) return merged.value;
}
