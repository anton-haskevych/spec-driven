import { realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import type { AsyncRunner } from "../../core/run";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { readClaudeInstallation, type ClaudeInstallation } from "../claude/installation";
import type { ClaudeFindingsCheck } from "../claude/review-findings";
import { prepareClaude } from "../claude/launch";
import { sameSession, sameSource } from "../identity";
import { verifyPilotWorkspace } from "../pilot-workspace";
import { publishedFileReviewRefusal } from "../planning";
import type { SessionRef, SessionSnapshot } from "../sessions";
import { publishedAuthorPlan, type AuthorDeps } from "./author-bridge";
import { reviewToken } from "./managed-review-binding";
import { pendingPickup, pickupFile, retired } from "./pickup-state";
import { checkReceipts } from "./planning-decisions-native";
import type { PlanningScope } from "./planning-evidence";
import { publicationReceipts } from "./planning-publication";
import type { PlanningTransition } from "./planning-transition";
import { currentReviewCheckout } from "../../launch/managed";

export interface ClaudeReviewHost extends AuthorDeps {
  catalog: AsyncRunner;
  refreshSessions(): Promise<Result<SessionSnapshot>>;
}

export interface ClaudeReviewPlan {
  kind: "invitation-only";
  author: PlanningScope["author"];
  publicationTurn: string;
  receiptDigest: string;
  reviewTurn: string;
  target: { spec: string; cwd: string; commit: string; branch: string };
  reviewer: { kind: "fresh-root"; source: typeof CLAUDE_CODE_SOURCE; installation: ClaudeInstallation };
  entry: { prompt: string; skill: string; procedure: string };
}

type Request = { action: "ask" } | { action: "confirm"; reviewTurn: string };
type Recipient = { check?: ClaudeFindingsCheck; ref: SessionRef; live(): Promise<boolean> };
type Proposal = Omit<ClaudeReviewPlan, "reviewTurn">;
type Published = NonNullable<Awaited<ReturnType<typeof publishedAuthorPlan>>>;
const changed = { ok: false, reason: "Verify the published plan, free Claude checkout and separate invitation decision. Preserve both checkouts." } as const;

function available(snapshot: SessionSnapshot, { author, cwd, original }: PlanningScope, reviewer?: SessionRef) {
  if (snapshot.coverage.some(c => c.state === "unavailable")) return false;
  for (const source of [author.source, CLAUDE_CODE_SOURCE]) {
    const coverage = snapshot.coverage.filter(c => sameSource(c.source, source));
    if (coverage.length !== 1 || coverage[0]?.state !== "complete") return false;
  }
  const root = (ref: SessionRef, dir: string) => {
    const matches = snapshot.sessions.filter(s => sameSession(s.ref, ref));
    const row = matches[0];
    return matches.length === 1 && row?.cwd === dir && row.status === "busy" && !row.attention && !row.parent && !row.continuation;
  };
  if (!root(author, cwd) || (reviewer && !root(reviewer, original))) return false;
  return snapshot.sessions.every(s => {
    if (sameSession(s.ref, author) || (reviewer && sameSession(s.ref, reviewer))) return true;
    const path = realpathSync.native(s.cwd);
    return [cwd, original].every(dir => path !== dir && !path.startsWith(dir + sep));
  });
}

function digest(value: string) {
  return Bun.CryptoHasher.hash("sha256", value, "hex");
}

function decision(proposal: Proposal) {
  const { spec, commit, cwd } = proposal.target;
  const reply = "Review " + spec + " with Claude.";
  const question = [
    `Review ${spec} at ${commit} in ${JSON.stringify(cwd)} with a fresh Claude session?`,
    "Run the council and five specialists. Apply agreed corrections and findings only.",
    "Deliver to the published plan's origin on " + proposal.target.branch + " under docs policy when available. No implementation.",
    "Reviewer installation " + JSON.stringify(proposal.reviewer.installation.root) + " " + proposal.reviewer.installation.version,
  ].join("\n");
  return { question, reply };
}

async function observe(source: Published, host: ClaudeReviewHost, request: Request, reviewer?: Recipient): Promise<Proposal | undefined> {
  const { plan, publicationTurn, deps, endpoint, receipt } = source;
  const { scope, defaultBranch } = plan.project;
  const { original: cwd, author, spec, revision } = scope;
  const sessions = await host.refreshSessions();
  if (!sessions.ok || !available(sessions.value, scope, reviewer?.ref)) return;
  const installed = await readClaudeInstallation(cwd, host.catalog, AbortSignal.timeout(5000));
  const launch = prepareClaude({ subCommand: "review", spec, hold: false }, {});
  if (!installed.ok || !launch.ok || installed.value.revision !== revision || installed.value.version !== host.assets.version) return;
  const dir = join(installed.value.root, "skills/spec");
  const proposal: Proposal = {
    kind: "invitation-only", author, publicationTurn, receiptDigest: digest(receipt),
    target: { spec, cwd, branch: defaultBranch, commit: plan.publish },
    reviewer: { kind: "fresh-root", source: CLAUDE_CODE_SOURCE, installation: installed.value },
    entry: { prompt: launch.value.prompt, skill: join(dir, "SKILL.md"), procedure: join(dir, "review.md") },
  };
  const receipts = publicationReceipts(plan, publicationTurn);
  const rpc = await deps.connectAuthor(endpoint);
  if (!rpc.ok) return;
  try {
    const chain = request.action === "ask" ? receipts : [...receipts,
      { questionTurn: publicationTurn, turn: request.reviewTurn, ...decision(proposal) }];
    await checkReceipts(rpc.value, scope, chain);
  } finally { rpc.value.close(); }
  if (reviewer && !await reviewer.live()) return;
  return proposal;
}

// Import-only. The normal Claude review procedure includes a send to origin.
// Never dispatch it from this plan. Delivery, review writes and publication
// each need their own evidence before any such path can be enabled.
export function planClaudeReview(input: PlanningTransition, action: Request, host: ClaudeReviewHost) {
  return verifyPlan(input, action, host);
}

// Revalidation can account for the exact occupied root, but cannot issue an invitation.
export async function recheckClaudeReview(input: PlanningTransition, invitation: ClaudeReviewPlan, reviewer: Recipient, host: ClaudeReviewHost) {
  if (!sameSource(reviewer.ref.source, CLAUDE_CODE_SOURCE)) return false;
  const result = await verifyPlan(input, { action: "confirm", reviewTurn: invitation.reviewTurn }, host, reviewer);
  return result.ok && isDeepStrictEqual(result.value, invitation);
}

async function verifyPlan(input: PlanningTransition, action: Request, host: ClaudeReviewHost, reviewer?: Recipient):
  Promise<Result<ClaudeReviewPlan | { kind: "question"; question: string }>> {
  try {
    const transition = structuredClone(input);
    const request = structuredClone(action);
    if (request.action !== "ask" && (request.action !== "confirm" || !reviewToken(request.reviewTurn))) return changed;
    const source = await publishedAuthorPlan(transition, host, reviewer?.check?.local);
    if (!source || !reviewToken(source.publicationTurn)) return changed;
    const proposal = await observe(source, host, request, reviewer);
    if (!proposal || !isDeepStrictEqual(proposal, await observe(source, host, request, reviewer))) return changed;
    const latest = await publishedAuthorPlan(transition, host, reviewer?.check?.local);
    if (!latest || latest.receipt !== source.receipt || latest.endpoint !== source.endpoint) return changed;
    const { runner } = latest.deps;
    const { cwd, spec } = proposal.target;
    const target = { ...proposal.target, commit: reviewer?.check?.local?.reviewedAt ?? proposal.target.commit };
    const workspace = verifyPilotWorkspace(cwd, transition.cwd, runner);
    const pickup = pickupFile(transition.cwd, runner);
    const destination = pickupFile(cwd, runner);
    if (!workspace.ok || workspace.value !== cwd || pendingPickup(pickup) || retired(pickup, proposal.author)
      || pendingPickup(destination) || (reviewer && retired(destination, reviewer.ref)) || !currentReviewCheckout(target, runner)
      || publishedFileReviewRefusal(cwd, spec, runner)) return changed;
    return request.action === "ask"
      ? { ok: true, value: { kind: "question", question: decision(proposal).question } }
      : { ok: true, value: structuredClone({ ...proposal, reviewTurn: request.reviewTurn }) };
  } catch { return changed; }
}
