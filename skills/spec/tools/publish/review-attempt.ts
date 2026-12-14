import { lstatSync } from "node:fs";
import { join } from "node:path";
import { createExclusive, readIfPresent } from "../claims/atomic-file";
import { fullCommit } from "../core/commit";

// The lease protects a concurrent writer. This receipt also survives a lost
// response and a ref returning to its old value. Never key it by the reply.
export function reviewAttempt(common: string, reviewedAt: string, evidence: unknown) {
  if (!fullCommit(reviewedAt)) throw Error("Missing findings commit");
  const file = join(common, "spec-driven-review-send-" + reviewedAt);
  const expected = Bun.CryptoHasher.hash("sha256", JSON.stringify(evidence), "hex");
  function read() {
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return;
    if (!stat.isFile() || stat.nlink !== 1) throw Error("Unsafe review attempt");
    return readIfPresent(file);
  }
  return {
    begin: () => createExclusive(file, expected, crypto.randomUUID()),
    matches: () => read() === expected,
    absent: () => read() === undefined,
  };
}
