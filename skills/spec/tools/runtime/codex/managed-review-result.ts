import { realpathSync } from "node:fs";
import { sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../../claims/managed-store";
import { gitAt } from "../../core/git";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import type { PlanSource } from "../../plan/read-plans";
import { reviewAttempt } from "../../publish/review-attempt";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { sameSession, sameSource } from "../identity";
import type { SessionRef, SessionSnapshot } from "../sessions";
import type { ManagedReviewAuthority, ReviewPublication } from "./managed-review";
import { ManagedReviewBinding, reviewToken } from "./managed-review-binding";
import { checkedResult } from "./managed-review-result-git";
import { reportedReview, type ManagedPanelReceipt } from "./managed-review-result-panel";
import { localRunner } from "./planning-publication-git";
import { pushReview } from "./review-publication-git";
import type { ReviewBridgePorts } from "./review-bridge";
import type { ReviewerReads } from "./reviewer-receipts-native";

type Invitation = Extract<Awaited<ReturnType<ManagedReviewAuthority["read"]>>, { ok: true }>["value"];

export interface ConfirmedReviewer {
  invitation: Invitation;
  reviewer: SessionRef;
  firstTurn: string;
}

export interface ReviewResultScope {
  action: "publish-review";
  confirmation: ConfirmedReviewer;
  reviewedAt: string;
  publishedAt: string;
  destination: string;
  artifact: Parameters<ReviewBridgePorts["commit"]>[0];
}

type Recipient = Pick<ReviewPublication, "author" | "holder" | "generation" | "common" | "cwd" | "originKey">;

export type ReviewApproval<Scope> = { scope: Scope; turn: string; approved: true; unanswered: false };

export interface ManagedReviewResultAuthority {
  runner: Runner;
  invitation: ManagedReviewAuthority;
  reads: ReviewerReads;
  confirmed(): Promise<Result<ConfirmedReviewer>>;
  publication(): Promise<Result<ReviewApproval<ReviewResultScope>>>;
  panel(): Promise<Result<ManagedPanelReceipt>>;
  recipient(): Promise<Result<{ current: Recipient; snapshot: SessionSnapshot; plans: PlanSource }>>;
}

const changed = { ok: false, reason: "Cannot confirm the published review. Preserve the evidence and reconcile the invitation, reports and origin before retrying." } as const;

type Assignment = { child?: string };

function independent(snapshot: SessionSnapshot, { reviewer, invitation }: ConfirmedReviewer, assigning?: Assignment) {
  const { author, cwd } = invitation.scope.publication;
  for (const ref of [author, reviewer]) {
    const sources = snapshot.coverage.filter(c => sameSource(c.source, ref.source));
    const roots = snapshot.sessions.filter(s => sameSession(s.ref, ref));
    const root = roots[0];
    if (sources.length !== 1 || sources[0]?.state !== "complete" || roots.length !== 1 || !root
      || root.cwd !== cwd || root.attention || root.parent || root.continuation
      || root.status !== (ref === author || assigning ? "busy" : "idle")) return false;
  }
  const id = assigning?.child;
  if (id) {
    const children = snapshot.sessions.filter(s => sameSession(s.ref, { ...reviewer, id }));
    const child = children[0];
    if (children.length !== 1 || !child || child.status !== "busy" || child.attention || child.cwd !== cwd
      || !child.parent || !sameSession(child.parent, reviewer)) return false;
  }
  return snapshot.sessions.every(s => {
    if (sameSession(s.ref, author) || sameSession(s.ref, reviewer)) return true;
    if (assigning && s.parent && sameSession(s.parent, reviewer) && sameSource(s.ref.source, reviewer.source)
      && !s.continuation && s.cwd === cwd) return true;
    const path = realpathSync.native(s.cwd);
    return path !== cwd && !path.startsWith(cwd + sep);
  });
}

export async function currentRecipient(authority: Pick<ManagedReviewResultAuthority, "recipient">,
  confirmation: ConfirmedReviewer, assigning?: Assignment) {
  const { author, generation, cwd, common, originKey, holder } = confirmation.invitation.scope.publication;
  const recipient = await authority.recipient();
  if (!recipient.ok || !isDeepStrictEqual(recipient.value.current, { author, generation, cwd, common, originKey, holder })
    || !independent(recipient.value.snapshot, confirmation, assigning)) return;
  return recipient.value.plans;
}

async function evidence(spec: string, authority: ManagedReviewResultAuthority) {
  const binding = await ManagedReviewBinding.read(spec, authority);
  if (!binding) return;
  const sent = structuredClone(await authority.publication());
  if (!sent.ok) return;
  const panel = structuredClone(await authority.panel());
  if (!panel.ok) return;
  return { binding, publication: sent.value, panel: panel.value };
}

const interrupted = { ok: false, reason: "Upload uncertain. Check the exact published review before retrying." } as const;

function upload(scope: ReviewResultScope, runner: Runner, attempt: ReturnType<typeof reviewAttempt>) {
  const { destination, publishedAt } = scope;
  const p = scope.confirmation.invitation.scope.publication;
  const base = destination === "refs/heads/" + p.defaultBranch ? p.main : p.head;
  const git = gitAt(p.cwd, runner);
  const origin = git.out(["remote", "get-url", "origin"]);
  const key = claimOriginKey(git);
  if (!origin.ok || !origin.value.startsWith("/") || !key.ok || key.value !== p.originKey) return changed;
  if (!attempt.begin()) return changed;
  if (!pushReview(git, origin.value, destination, base, publishedAt)) return interrupted;
}

async function verifyResult(spec: string, authority: ManagedReviewResultAuthority, send?: { scope: ReviewResultScope; turn: string }) {
  try {
    const initial = await evidence(spec, authority);
    if (!initial) return changed;
    const { binding, publication, panel } = initial;
    const { confirmation } = binding;
    const { pickup } = binding.scope;
    const { reviewer, firstTurn, invitation } = confirmation;
    const { scope, turn } = publication;
    const { publicationTurn, reviewTurn } = invitation;
    const { author, cwd, head } = invitation.scope.publication;
    if (!reviewToken(turn) || [publicationTurn, reviewTurn, firstTurn].includes(turn)
      || !isDeepStrictEqual(scope.confirmation, confirmation) || scope.action !== "publish-review"
      || publication.approved !== true || publication.unanswered !== false
      || (send && !isDeepStrictEqual(send, { scope, turn }))) return changed;
    const runner = localRunner(authority.runner);
    const stage = send ? "before" : "published";
    return await withWorkspaceLease(cwd, runner, async verify => {
      const initialPlans = await currentRecipient(authority, confirmation);
      if (!initialPlans) return changed;
      const record = checkedResult(scope, pickup, initialPlans, runner, stage);
      if (!record) return changed;
      const coverage = await reportedReview(binding, panel, record, authority.reads);
      if (!coverage || !isDeepStrictEqual(initial, await evidence(spec, authority))) return changed;
      const plans = await currentRecipient(authority, confirmation);
      const attempt = reviewAttempt(invitation.scope.publication.common, scope.reviewedAt, { publication, panel });
      if (!plans || (send && !isDeepStrictEqual(initial, await evidence(spec, authority)))
        || !isDeepStrictEqual(record, checkedResult(scope, pickup, plans, runner, stage)) || !verify().ok) return changed;
      if (send) {
        const failure = upload(scope, runner, attempt);
        if (failure) return failure;
        const after = await currentRecipient(authority, confirmation);
        if (!after || !isDeepStrictEqual(initial, await evidence(spec, authority)) || !attempt.matches()
          || !checkedResult(scope, pickup, after, runner, "published") || !verify().ok) return interrupted;
      } else if (!attempt.absent() && !attempt.matches()) return changed;
      return { ok: true, value: { kind: "findings" as const, author, reviewer, spec, head, reviewedAt: scope.reviewedAt,
        publishedAt: scope.publishedAt, destination: scope.destination, artifact: record, ...coverage } };
    });
  } catch { return changed; }
}

// Import-only. Sending requires a separate exact approval. Receipt checks never send.
export async function publishManagedReview(scope: ReviewResultScope, turn: string, authority: ManagedReviewResultAuthority): Promise<Result<string>> {
  try {
    const request = structuredClone({ scope, turn });
    const result = await verifyResult(request.scope.confirmation.invitation.scope.publication.spec, authority, request);
    return result.ok ? { ok: true, value: result.value.publishedAt } : result;
  } catch { return changed; }
}

export function receiveManagedReview(spec: string, authority: ManagedReviewResultAuthority) {
  return verifyResult(spec, authority);
}
