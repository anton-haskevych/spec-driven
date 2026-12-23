import type { ClaimStatus } from "../claims/rules";
import { rowKey } from "../core/row-key";

interface TargetedClaim {
  claim: { spec: string; phase: string };
  status: ClaimStatus;
}

export function indexBoardClaims<T extends TargetedClaim>(claims: readonly T[]): Map<string, T> {
  const shown = claims.filter(({ status }) => status !== "done" && status !== "gone");
  return new Map(shown.map((held) => [rowKey(held.claim), held]));
}
