import { gitAt } from "../../core/git";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import { pinCheckout, type Pickup } from "./pickup-state";

export function reviewCheckout(p: Pickup, runner: Runner, reviewedAt?: string): Result<true> {
  if (!p.orientation) {
    if (reviewedAt) return { ok: false, reason: "verify independent review entry before reporting a commit" };
    return pinCheckout(p, runner);
  }
  const git = gitAt(p.cwd, runner);
  if (!reviewedAt) {
    const current = git.out(["rev-parse", "--verify", "HEAD"]);
    if (!current.ok || current.value !== p.head) return { ok: false, reason: "review HEAD changed. Check the scoped commit with --reviewed-at" };
    const history = git.out(["diff", "--no-renames", "--quiet", "--diff-filter=a", p.head, "--", `docs/specs/${p.spec}/reviews`]);
    if (!history.ok) return { ok: false, reason: "unexpected review history change" };
    return { ok: true, value: true };
  }
  const pinned = pinCheckout({ ...p, head: reviewedAt }, runner);
  if (!pinned.ok) return pinned;
  const parents = git.out(["rev-list", "--parents", "-1", reviewedAt]);
  const diff = git.run(["diff", "--no-renames", "--name-status", "-z", p.head, reviewedAt, "--"]);
  if (!parents.ok || parents.value !== `${reviewedAt} ${p.head}` || diff.code || diff.stderr || !scopedReview(diff.stdout, p.spec)) {
    return { ok: false, reason: "expected one local commit on the review base with changes only in this spec and one new dated review. Preserve earlier findings." };
  }
  return { ok: true, value: true };
}

function scopedReview(stdout: string, spec: string): boolean {
  const fields = stdout.split("\0");
  if (fields.pop() !== "" || fields.length % 2) return false;
  const prefix = `docs/specs/${spec}/`;
  let snapshots = 0;
  for (let i = 0; i < fields.length; i += 2) {
    const path = fields[i + 1];
    if (!path?.startsWith(prefix)) return false;
    const local = path.slice(prefix.length);
    if (local.startsWith("reviews/")) {
      if (fields[i] !== "A" || !/^reviews\/\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(local)) return false;
      snapshots++;
    }
  }
  return snapshots === 1;
}
