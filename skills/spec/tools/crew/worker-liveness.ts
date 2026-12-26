import type { ClaimRow } from "../claims/claim-row";
import { livenessOf, type ClaimFact, type Liveness } from "../runtime/liveness";
import type { HostReading } from "../runtime/worker-host";
import { isSession, occupies, type Worker } from "./rules/crews";

const JUST_SENT_MS = 2 * 60_000;
const isJustSent = (sentAt: number | undefined, now: number) => sentAt !== undefined && now - sentAt < JUST_SENT_MS;

// Claude can stop a new chat at a question about the project before it reads its prompt. Its job then asks and has no
// process. Later the same facts mean that an idle session was ended, so this holds only for one that was just started.
export const asksBeforeItsFirstStep = ({ facts }: HostReading): boolean => {
  switch (facts.runtime) {
    case "claude": return facts.job === "asking" && facts.process === "none";
    case "codex": case "codex-cloud": case "claude-cloud": return false;
  }
};

// A session that a crew started minutes ago and that is no worker. It has no claim.
export function livenessOfStarted(reading: HostReading, sentAt: number | undefined, now: number): Liveness {
  const { facts } = reading;
  if (asksBeforeItsFirstStep(reading)) return { kind: "running" };
  switch (facts.runtime) {
    case "claude": return livenessOf({ ...facts, justSent: facts.justSent || isJustSent(sentAt, now) });
    case "codex": case "codex-cloud": case "claude-cloud": return livenessOf(facts);
  }
}

// Whether a worker runs, from its row, one look at its host and the claims. Hosts know nothing of rows.
export function livenessOfWorker(worker: Worker, { facts, changedAt }: HostReading, claims: readonly ClaimRow[], now: number): Liveness {
  if (worker.session === undefined) return livenessOf({ runtime: "not-started" });
  const { sentAt, state } = worker;
  const justSent = isJustSent(sentAt, now);
  switch (facts.runtime) {
    case "codex": return livenessOf(facts);
    case "codex-cloud": case "claude-cloud": {
      const onItsWay = state === "starting" || (state === "uncertain" && justSent);
      return livenessOf({ ...facts, ...(!occupies(worker) ? { row: "left" } : onItsWay && { row: "on its way" }) });
    }
    case "claude": {
      // A message woke it, and its job file is still the one from before.
      const outdated = justSent && sentAt !== undefined && changedAt !== undefined && Date.parse(changedAt) <= sentAt;
      return livenessOf({ ...facts, ...(outdated && { job: "none" as const }), justSent: facts.justSent || justSent, claim: claimOf(worker, claims) });
    }
  }
}

// It releases its claim last, once its hand-off is saved.
function claimOf(worker: Worker, claims: readonly ClaimRow[]): ClaimFact {
  if (claims.some(({ project, session }) => project === worker.project && isSession(worker, session))) return "held";
  return worker.claimedAt === undefined ? "none" : "released";
}
