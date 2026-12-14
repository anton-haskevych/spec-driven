import { createExclusive } from "../../claims/atomic-file";
import { releasePublished, type ReleaseDecision } from "../../commands/handoff-release";
import type { PublishedHandoff } from "../../commands/release-check";
import type { WorkerStep } from "../../commands/worker-step";
import { readEntry } from "./managed-entry-intent";
import { releasePath, releaseReadback } from "./release-decision";

export async function releaseAssignment(step: WorkerStep, proof: PublishedHandoff) {
  const { cwd, marker, handle, ownership } = step;
  const common = handle.reservation.repository;
  const { request } = proof;
  const publication = JSON.stringify({ handle, request });
  const assignment = Bun.CryptoHasher.hash("sha256", publication, "hex");
  const file = releasePath(common, request);
  let intent: string | undefined;
  const intact = () => step.current() && readEntry(marker + ".publication") === publication && readEntry(file) === intent;
  const decision: ReleaseDecision = {
    intact, helpers: step.helpers,
    current: async () => intact() && await step.active() && intact(),
    decide: cleanup => !!cleanup.child && intact(),
    reserve(cleanup) {
      if (!cleanup.child || !intact()) return false;
      intent = JSON.stringify({ cleanup, assignment });
      return createExclusive(file, intent, crypto.randomUUID()) && intact();
    },
  };
  if (!intact()) return false;
  const released = await releasePublished(cwd, proof, ownership, decision);
  if (!released.ok || released.value.kind !== "released" || !intact()) return false;
  const receipt = releaseReadback(common, proof, released.value.board, handle);
  return !!receipt && createExclusive(receipt.path, receipt.text, crypto.randomUUID())
    && readEntry(receipt.path) === receipt.text && intact();
}
