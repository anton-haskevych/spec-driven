import type { PrReview, PrRow } from "./checks/rollup";

// What a held PR is compared by. Everything else about it, CI included, wakes nobody.
export interface SeenPull {
  number: number;
  branch: string;
  headRefOid?: string;
  state: PrRow["state"];
  draft: boolean;
  review?: PrReview;
  reviewIds: readonly string[];
  held: boolean;
}

const REVIEWED: Record<PrReview, string> = { approved: "was approved", "changes-requested": "has changes requested", "review-required": "waits for a review again" };

// Nothing when both readings say the same.
export function pullNews(before: SeenPull | undefined, now: SeenPull): string | undefined {
  const pr = `PR #${now.number} (${now.branch})`;
  if (now.state !== before?.state) return `${pr} ${now.state === "MERGED" ? "was merged" : now.state === "CLOSED" ? "was closed" : before ? "was reopened" : "is open"}.`;
  // Only its state counts from here on. The list of ended PRs says nothing about reviews and labels.
  if (now.state !== "OPEN") return undefined;
  if (before.review === "approved" && before.headRefOid && now.headRefOid && now.headRefOid !== before.headRefOid
    && (now.review === "review-required" || now.reviewIds.join() === before.reviewIds.join()))
    return `${pr} changed after approval. Check review of the new head before merging.`;
  if (now.review !== before.review) return `${pr} ${now.review ? REVIEWED[now.review] : "needs no review now"}.`;
  if (now.reviewIds.join() !== before.reviewIds.join()) return `${pr} was reviewed again.`;
  if (now.headRefOid !== before.headRefOid) return `${pr} has new commits.`;
  if (now.held !== before.held) return `${pr} ${now.held ? "is held for review" : "is no longer held"}.`;
  if (now.draft !== before.draft) return `${pr} ${now.draft ? "is a draft again" : "is ready for review"}.`;
  return undefined;
}
