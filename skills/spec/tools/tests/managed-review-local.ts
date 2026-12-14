import { lstatSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type { Result } from "../core/result";
import { ManagedReviewBinding, reviewToken } from "../runtime/codex/managed-review-binding";
import {
  currentRecipient, publishManagedReview, receiveManagedReview,
  type ManagedReviewResultAuthority, type ReviewApproval, type ReviewResultScope,
} from "../runtime/codex/managed-review-result";
import { checkedLocalReview, prepareReviewScope, reviewBase } from "../runtime/codex/managed-review-result-git";
import { reportedReview, type ManagedPanelReceipt } from "../runtime/codex/managed-review-result-panel";
import { pickupFile } from "../runtime/codex/pickup-state";
import { localRunner } from "../runtime/codex/planning-publication-git";
import { saveReview } from "../runtime/codex/review-commit";
import { reviewerKey } from "../runtime/codex/review-evidence";
import { withWorkspaceLease } from "../workspaces/coordination";

type Authority = Omit<ManagedReviewResultAuthority, "publication" | "panel">;
type Scope = Pick<ReviewResultScope, "confirmation" | "artifact"> & { action: "commit-review"; evidence: string };
export type ReadLocalApproval = () => Promise<Result<ReviewApproval<Scope>>>;

const changed = { ok: false, reason: "Cannot verify local findings. Preserve the original checkout, panel and approval." } as const;
const interrupted = { ok: false, reason: "Local review write uncertain. Inspect the checkout and index before any retry." } as const;

// Keep the actual assignments in the controller. Neither the preview nor a
// replacement panel supplied by the caller can select threads for replay.
export function localFindings(authority: Authority, pending: ManagedPanelReceipt, disposableOrigin?: () => string) {
  const receipt = structuredClone(pending);
  const { confirmation, draft: artifact } = receipt;
  const { invitation, reviewer, firstTurn } = confirmation;
  const { publicationTurn, reviewTurn, scope: { publication } } = invitation;
  const { author, cwd, spec, head } = publication;
  const scope: Scope = { action: "commit-review", confirmation, artifact,
    evidence: "sha256:" + Bun.CryptoHasher.hash("sha256", JSON.stringify(receipt), "hex") };
  const used = new Set([publicationTurn, reviewTurn, firstTurn, ...receipt.result.seats.map(seat => seat.turn),
    ...receipt.reports.map(report => report.delivery?.ownerTurn)].map(id => reviewerKey(id ?? "")));
  const independent = (id: string) => reviewToken(id) && !used.has(reviewerKey(id));
  const runner = localRunner(authority.runner);
  let attempted = false;

  async function confirm(read: ReadLocalApproval) {
    try {
      if (attempted) return changed;
      const first = structuredClone(await read());
      if (!first.ok) return changed;
      const { turn } = first.value;
      if (!independent(turn)
        || !isDeepStrictEqual(first.value, { scope, turn, approved: true, unanswered: false })) return changed;

      async function current() {
        const binding = await ManagedReviewBinding.read(spec, authority);
        if (!binding || !isDeepStrictEqual(binding.confirmation, confirmation)
          || !isDeepStrictEqual(first, await read())) return;
        const plans = await currentRecipient(authority, confirmation);
        if (!plans || lstatSync(pickupFile(cwd, runner), { throwIfNoEntry: false })) return;
        return { binding, plans };
      }

      async function verify(reviewedAt?: string) {
        const initial = await current();
        if (!initial || !receipt.reports.every(report => report.delivery)) return;
        const { pickup } = initial.binding.scope;
        const coverage = await reportedReview(initial.binding, receipt, artifact, authority.reads);
        if (!coverage) return;
        const latest = await current();
        if (!latest) return;
        const valid = reviewedAt === undefined
          ? await reviewBase(publication, pickup, latest.plans, runner)
          : checkedLocalReview(publication, pickup, latest.plans, runner, reviewedAt, artifact);
        if (valid) return { pickup, coverage, plans: latest.plans };
      }

      const result = await withWorkspaceLease(cwd, runner, async lease => {
        const ready = await verify();
        if (!ready || attempted || !lease().ok) return changed;
        attempted = true;
        const saved = saveReview(ready.pickup, runner, artifact);
        if (!saved.ok || !lease().ok || !await verify(saved.value) || !lease().ok) return interrupted;
        return saved;
      });
      if (!result.ok) return result;
      const reviewedAt = result.value;
      async function inspect() {
        try {
          const inspected = await withWorkspaceLease(cwd, runner, async lease => {
            const fresh = await verify(reviewedAt);
            if (!fresh || !lease().ok) return changed;
            return { ok: true, value: structuredClone({ kind: "local-findings" as const, author, reviewer, spec,
              head, reviewedAt, artifact, ...fresh.coverage }) };
          });
          return inspected.ok ? { ...inspected, preparePublication } : inspected;
        } catch { return changed; }
      }
      let prepared = false;
      async function preparePublication() {
        try {
          return await withWorkspaceLease(cwd, runner, async lease => {
            if (prepared || !disposableOrigin) return changed;
            const fresh = await verify(reviewedAt);
            if (!fresh || !lease().ok) return changed;
            const origin = disposableOrigin();
            const target = prepareReviewScope({ confirmation, reviewedAt, artifact }, fresh.pickup, fresh.plans, runner);
            if (!target || !lease().ok) return changed;
            prepared = true;
            return { ok: true, value: publicationTrial(authority, receipt, target, origin,
              id => independent(id) && reviewerKey(id) !== reviewerKey(turn),
              async () => isDeepStrictEqual(first, await read())) };
          });
        } catch { return changed; }
      }
      return { ok: true, value: { reviewedAt, inspect } } as const;
    } catch { return attempted ? interrupted : changed; }
  }
  return { scope: structuredClone(scope), confirm };
}

type ReadPublication = ManagedReviewResultAuthority["publication"];
const reconcile = { ok: false, reason: "Verify the separate publication approval and original local decision. Preserve the review." } as const;

function publicationTrial(authority: Authority, receipt: ManagedPanelReceipt, scope: ReviewResultScope, origin: string,
  independent: (turn: string) => boolean, localApproved: () => Promise<boolean>) {
  const { cwd, spec } = scope.confirmation.invitation.scope.publication;
  let attempted: ManagedReviewResultAuthority | undefined;

  async function send(read: ReadPublication) {
    try {
      if (attempted) return reconcile;
      const decision = structuredClone(await read());
      if (!decision.ok) return reconcile;
      const { turn } = decision.value;
      if (!independent(turn) || !isDeepStrictEqual(decision.value, { scope, turn, approved: true, unanswered: false }))
        return reconcile;
      const bound: ManagedReviewResultAuthority = {
        ...authority,
        panel: async () => ({ ok: true, value: receipt }),
        async publication() {
          return isDeepStrictEqual(decision, await read()) && await localApproved() ? decision : reconcile;
        },
        async recipient() {
          const current = await authority.recipient();
          return lstatSync(pickupFile(cwd, authority.runner), { throwIfNoEntry: false }) ? reconcile : current;
        },
        runner: { run(argv, options) {
          if (argv[1] === "push") {
            // A failed transport can still have updated origin. Retain the exact readers for read-only recovery.
            if (attempted || options?.cwd !== cwd || argv.at(-2) !== origin) throw Error(reconcile.reason);
            attempted = bound;
          }
          return authority.runner.run(argv, options);
        } },
      };
      return await publishManagedReview(scope, turn, bound);
    } catch { return reconcile; }
  }
  async function receive() {
    return attempted ? receiveManagedReview(spec, attempted) : reconcile;
  }
  return { scope: structuredClone(scope), send, receive };
}
