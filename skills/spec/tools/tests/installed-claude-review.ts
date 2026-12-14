import { ProofRefusal } from "./installed-file-proof-catalogs";
import { withClaudeReview } from "./managed-review-claude";

// Invitation-only smoke check. No launch, remote write or public dispatch.
try {
  const value = await withClaudeReview(async ({ entry, input }) => ({ kind: "invitation", entry, input }));
  await Bun.write(Bun.stdout, JSON.stringify({ ok: true, proof: "controlled-sdk", value }) + "\n");
  process.exit(0);
} catch (error) {
  const reason = error instanceof ProofRefusal ? error.message : "Cannot verify the private Claude review.";
  await Bun.write(Bun.stdout, JSON.stringify({ ok: false, proof: "controlled-sdk", reason }) + "\n");
  process.exit(1);
}
