import { isDeepStrictEqual } from "node:util";
import { fullCommit } from "../../core/commit";
import type { Result } from "../../core/result";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { checkoutPath, terminalWord } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import { sameSource } from "../identity";
import type { SessionRef } from "../sessions";
import { ManagedReviewBinding } from "./managed-review-binding";
import { matchesPersonaPath, REVIEWERS } from "./personas";
import type { Pickup } from "./pickup-state";
import { independentSuccessor } from "./review-assignment";
import { reviewerPrompt } from "./review-panel-prompts";
import type { Delivery } from "./review-delivery";
import { reviewEvidence, reviewerKey } from "./review-evidence";
import { readPanel, type ReviewerReads } from "./reviewer-receipts-native";

export { reviewerPrompt };

type Role = typeof REVIEWERS[number];
export interface ReviewerSeat {
  role: Role;
  path: string;
  delegate?: { session: SessionRef; turn: string; instructions: string; timedOut?: true; delivery?: Delivery };
}

// Reading seat IDs from the review itself would let a document choose which native threads to inspect.
export interface ReviewPanel {
  pickup: Pickup;
  owner: SessionRef;
  author: SessionRef;
  seats: readonly ReviewerSeat[];
}

export type SpecialistOutcome =
  | { role: Role; verdict: "sound" | "fix-then-proceed" | "rethink" }
  | { role: Role; gap: "missing" | "idle" | "empty" | "failed" | "timeout" };

function token(s?: string | null) {
  return !!s && terminalWord(s) && s.trim() === s && s !== "-";
}

export function independentReview(scope: Omit<ReviewPanel, "seats">, binding?: ManagedReviewBinding) {
  const { pickup: p, owner, author } = scope;
  if (p.schema !== 2 || p.mode !== "review" || !token(p.orientation)
    || (p.reviewTurn !== undefined && p.reviewTurn !== p.orientation)
    || ![p.cwd, p.original, p.root].every(checkoutPath) || !fullCommit(p.head) || !token(p.revision) || !SPEC_NAME.test(p.spec)
    || !sameSource(owner.source, LOCAL_CODEX) || !token(owner.id) || !token(author.id) || p.successor !== owner.id
    || !independentSuccessor(owner.id, author.id, p.idleChildren)) return false;
  return binding ? ManagedReviewBinding.matches(binding, scope)
    : sameSource(author.source, LOCAL_CODEX) && p.outgoing === author.id;
}

function validSelection(panel: ReviewPanel, binding?: ManagedReviewBinding) {
  const { pickup: p, owner, author, seats } = panel;
  if (!independentReview(panel, binding) || seats.length !== REVIEWERS.length) return false;
  const excluded = new Set([author.id, p.outgoing, owner.id, ...(p.idleChildren ?? [])].map(reviewerKey));
  const roles = new Set<Role>(REVIEWERS);
  return seats.every(({ role, path, delegate }) => {
    if (!roles.delete(role) || !matchesPersonaPath(p.cwd, p.root, role, path)) return false;
    if (!delegate) return true;
    const { session, turn, instructions } = delegate;
    const key = reviewerKey(session.id);
    if (!sameSource(session.source, owner.source) || !token(session.id) || excluded.has(key)
      || !token(turn) || !instructions.trim()) return false;
    excluded.add(key);
    return true;
  });
}

function matchesReview(panel: ReviewPanel, record: { path: string; text: string }, results: SpecialistOutcome[]) {
  const { pickup: p, seats } = panel;
  return reviewEvidence(record.path, record.text, (role, path, id, outcome) => {
    const seat = seats.find((s) => s.role === role);
    const result = results.find((r) => r.role === role);
    return !!seat && !!result && id === (seat.delegate?.session.id ?? "-")
      && matchesPersonaPath(p.cwd, p.root, role, path)
      && outcome === ("gap" in result ? result.gap : result.verdict);
  });
}

export async function verifyReviewerReceipts(
  reads: ReviewerReads, panel: ReviewPanel, record: { path: string; text: string },
  binding?: ManagedReviewBinding,
): Promise<Result<SpecialistOutcome[]>> {
  const unavailable = { ok: false, reason: "Cannot verify specialist participation. Preserve the review and its gaps." } as const;
  try {
    const expected = structuredClone({ panel, record });
    if (!validSelection(expected.panel, binding)) return unavailable;
    const results = await readPanel(reads, expected.panel,
      (seat) => reviewerPrompt(expected.panel.pickup, seat, seat.delegate.instructions), binding);
    if (!isDeepStrictEqual(expected, { panel, record }) || !validSelection(expected.panel, binding)
      || !matchesReview(expected.panel, expected.record, results)) return unavailable;
    return { ok: true, value: results };
  } catch {
    return unavailable;
  }
}
