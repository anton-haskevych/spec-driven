import { isDeepStrictEqual } from "node:util";
import { validHolder } from "../../claims/managed-owner";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { terminalWord } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { sameSource, sessionKey } from "../identity";
import type { ConfirmedReviewer, ManagedReviewResultAuthority } from "./managed-review-result";
import type { Pickup } from "./pickup-state";
import { reviewerKey } from "./review-evidence";
import type { ReviewPanel } from "./reviewer-receipts";

type Authority = Pick<ManagedReviewResultAuthority, "invitation" | "confirmed" | "reads">;
type Scope = Omit<ReviewPanel, "seats">;

export function reviewToken(id: string) {
  return typeof id === "string" && terminalWord(id) && id.trim() === id && id !== "-";
}

// The saved Claude approval and the independent fresh-root acknowledgement
// come from different readers. Never infer either from a pickup or report.
export class ManagedReviewBinding {
  readonly #scope: Scope;

  private constructor(readonly confirmation: ConfirmedReviewer) {
    const { reviewer, firstTurn, invitation: { scope } } = confirmation;
    const { spec, cwd, head, author } = scope.publication;
    const { root, revision } = scope.reviewer.installation;
    const pickup: Pickup = { schema: 2, mode: "review", spec, cwd, original: cwd, head, root, revision,
      outgoing: sessionKey(author), successor: reviewer.id, orientation: firstTurn, reviewTurn: firstTurn };
    this.#scope = structuredClone({ pickup, owner: reviewer, author });
  }

  get scope() { return structuredClone(this.#scope); }

  static matches(binding: ManagedReviewBinding, { pickup, owner, author }: Scope) {
    return isDeepStrictEqual(binding.#scope, { pickup, owner, author });
  }

  static async read(spec: string, authority: Authority) {
    if (typeof spec !== "string" || !SPEC_NAME.test(spec) || !sameSource(authority.reads.source, LOCAL_CODEX)) return;
    const invite = structuredClone(await authority.invitation.read());
    if (!invite.ok) return;
    const confirmed = structuredClone(await authority.confirmed());
    if (!confirmed.ok) return;
    const { reviewer, firstTurn, invitation } = confirmed.value;
    const { publicationTurn, reviewTurn, scope } = invitation;
    const { author, generation, holder } = scope.publication;
    if (!isDeepStrictEqual(invite.value, invitation) || scope.action !== "invite-review" || scope.shared !== true
      || invitation.approved !== true || invitation.unanswered !== false || scope.publication.spec !== spec
      || !sameSource(author.source, CLAUDE_CODE_SOURCE) || !validHolder(holder)
      || ![author.id, reviewer.id, generation, firstTurn, publicationTurn, reviewTurn].every(reviewToken)
      || new Set([publicationTurn, reviewTurn, firstTurn]).size !== 3 || scope.reviewer.kind !== "fresh-root"
      || !sameSource(scope.reviewer.source, LOCAL_CODEX) || scope.reviewer.installation.enabled !== true
      || !sameSource(reviewer.source, LOCAL_CODEX) || reviewer.id === sessionKey(author)
      || reviewerKey(reviewer.id) === reviewerKey(author.id)) return;
    return new ManagedReviewBinding(confirmed.value);
  }
}
