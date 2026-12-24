import { nameOf, type Worker } from "./crews";

export interface MergeWish {
  // Of the PR.
  branch: string;
  // Without waiting for CI.
  now: boolean;
  // The person who asked for this work wants to review the PR first.
  hold: boolean;
}

// Why this session may not merge that PR. A merge can't be taken back, so a crew's worker merges only what it was sent to
// merge. A person's session does what it is told.
export function mergeRefusal(worker: Worker | undefined, { branch, now, hold }: MergeWish): string | undefined {
  const sent = worker?.run === undefined ? undefined : worker;
  if (hold || sent?.launch?.hold) return "this work was started with hold, so a person reviews and merges it";
  if (!sent) return undefined;
  if (sent.kind !== "babysit") return `the worker on ${nameOf(sent)} leaves the merge to its overseer and the PR's babysitter`;
  if (sent.branch !== branch) return `the worker on ${nameOf(sent)} merges only ${sent.branch ?? "its own branch"}, and this PR is on ${branch}`;
  return now ? "only a person may merge without waiting for CI (--now)" : undefined;
}
