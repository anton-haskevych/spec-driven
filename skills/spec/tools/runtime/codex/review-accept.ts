import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import type { Pickup } from "./pickup-state";
import { committedReview } from "./review-commit";
import { verifyReviewerReceipts, type ReviewPanel, type SpecialistOutcome } from "./reviewer-receipts";
import type { ReviewerReads } from "./reviewer-receipts-native";

export interface ReviewCoverage {
  kind: "gaps" | "reported";
  specialists: SpecialistOutcome[];
}

export async function acceptReview(
  runner: Runner, reviewedAt: string, pickup: Pickup, panel: ReviewPanel, reads: ReviewerReads,
): Promise<Result<ReviewCoverage>> {
  const changed = { ok: false, reason: "Cannot match the review commit and specialist panel to this pickup. Preserve the reservation." } as const;
  try {
    const expected = structuredClone(pickup);
    if (!isDeepStrictEqual(panel.pickup, expected)) return changed;
    const record = committedReview(expected, runner, reviewedAt);
    if (!record.ok) return record;
    const receipts = await verifyReviewerReceipts(reads, panel, record.value);
    if (!receipts.ok) return receipts;
    const current = committedReview(expected, runner, reviewedAt);
    if (!current.ok) return current;
    if (!isDeepStrictEqual(record.value, current.value) || !isDeepStrictEqual(pickup, expected)
      || !isDeepStrictEqual(panel.pickup, expected)) return changed;
    const specialists = receipts.value;
    const kind = specialists.some((seat) => "gap" in seat) ? "gaps" : "reported";
    return { ok: true, value: { kind, specialists } };
  } catch {
    return changed;
  }
}
