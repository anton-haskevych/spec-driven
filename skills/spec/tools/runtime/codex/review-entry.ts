import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { systemAsyncRunner, systemRunner } from "../../core/run";
import { planningRefusal } from "../planning";
import { ReviewCheck } from "./author-review-check";
import { inspectCandidate } from "./candidate";
import { codexIdentity, runCodexEntry, type CodexEntryDeps } from "./entry";
import { verifyCodexCaller } from "./verify-session";
import { connectPickup, verifyPickup } from "./pickup-native";
import { pendingPickup, pickupFile, pinCheckout, type Pickup } from "./pickup-state";
import { checkPlanningCommit } from "./planning-commit";
import type { PlanningPrompt } from "./planning-decisions";
import { localRunner } from "./planning-publication-git";
import { publishedPolicy, reviewSource } from "./published-review";
import { probeCodex } from "./probe";
import type { ProbeRpc } from "./probe-rpc";
import { runReviewBridge, type ReviewBridgePorts } from "./review-bridge";
import type { ReviewCheckpoint } from "./review-checkpoint";
import { replayPanel, type Review } from "./review-replay";
import { saveReview } from "./review-commit";
import { approvedPlan, reviewerTurns, type Assignment } from "./review-entry-native";
import type { ReviewContext } from "./review-panel-prompts";
import { connectReadOnly } from "./transport";

type Draft = Parameters<ReviewBridgePorts["commit"]>[0];
type Host = Pick<CodexEntryDeps, "env" | "runner" | "now" | "observe"> & {
  cwd: string; connect: typeof connectPickup; reviewCurrent?(): boolean;
  checkpoint?: ReviewCheckpoint;
  recovered?: string;
};
export interface ReviewEntry {
  spec: string;
  head: string;
  revision: string;
  prompts: PlanningPrompt[];
  projectCouncil?: string[];
  // One observed capacity per batch, in order. Replay prior assignments by
  // task_name. Omitted means not yet assigned, null means genuinely missing.
  slots: number[];
  assignments: Record<string, Assignment>;
  // Supply the verified context only after considering council reports.
  // Keep questions on replay. An explicit [] means no genuine forks.
  council?: { questions: string[]; context?: ReviewContext };
  synthesis?: { questions: string[]; commit?: Draft };
}

const stopped = { ok: false, reason: "Review evidence unavailable or changed. Preserve the reservation." } as const;

function nativeHost(): Host {
  return {
    cwd: realpathSync(process.cwd()), env: process.env, runner: systemRunner, connect: connectPickup,
    now: () => new Date().toISOString(), observe: request => probeCodex(request, {
      runner: systemAsyncRunner, connect: connectReadOnly, observedAt: new Date().toISOString(),
    }),
  };
}

// Import-only private boundary. Return one batch of canonical prompts at a
// time. The caller runs the native tools and supplies IDs, never report text,
// approval flags or an alternate endpoint. Only an explicit draft can commit.
export async function runReviewEntry(input: ReviewEntry, host: Host = nativeHost()): Promise<Review> {
  const check = new ReviewCheck();
  const blocked = (reason: string = check.refusal().reason): Review =>
    ({ ok: false, kind: "blocked", reason, seats: [], reports: [], batches: [], rows: [] });
  try {
    const step = structuredClone(input);
    const { spec, head, revision } = step;
    const { cwd, connect } = host;
    const runner = localRunner(host.runner);
    check.stage = "package";
    const assets = inspectCandidate(join(import.meta.dir, "../../../../.."));
    if (!assets.ok) return blocked();
    check.stage = "reservation";
    const file = pickupFile(cwd, runner);
    const p = pendingPickup(file);
    if (p?.mode !== "review" || p.spec !== spec || p.head !== head || p.cwd !== cwd
      || p.root !== assets.value.root || p.revision !== revision) return blocked();
    check.stage = "checkout";
    const { checkpoint, recovered } = host;
    if (recovered ? !checkpoint || checkpoint.checkout(p, runner, step.synthesis?.commit) !== recovered
      : !pinCheckout(p, runner).ok) return blocked();
    check.stage = "reviewer-identity";
    const deps: CodexEntryDeps = { ...host, runner, assets: assets.value, checkPlanning: planningRefusal };
    const owner = codexIdentity(revision, deps);
    if (!owner.ok || owner.value.id !== p.successor) return blocked();
    check.stage = "discovery";
    const native = await verifyCodexCaller(cwd, owner.value, deps);
    if (!native.ok || !native.value.endpoint) return blocked();
    const endpoint = native.value.endpoint;
    deps.connectReview = async path => path === endpoint ? connect(path) : stopped;
    check.stage = "connection";
    const connection = await connect(endpoint);
    if (!connection.ok) return blocked();
    const rpc = connection.value;
    try {
      return await reviewWithSession(step, p, { file, host, deps, check, blocked, rpc, endpoint });
    } finally { rpc.close(); }
  } catch { return blocked(); }
}

interface ReviewSession {
  file: string;
  host: Host;
  deps: CodexEntryDeps;
  check: ReviewCheck;
  blocked(reason?: string): Review;
  rpc: ProbeRpc;
  endpoint: string;
}

async function reviewWithSession(step: ReviewEntry, p: Pickup, session: ReviewSession): Promise<Review> {
  const { file, host, deps, check, blocked, rpc, endpoint } = session;
  const { checkpoint, recovered, cwd } = host;
  const { spec, head, revision } = step;
  const { runner } = deps;
  const skill = join(p.root, "skills/spec/SKILL.md");
  const selection = await check.installed("reviewer-catalog", rpc, p, skill);
  if (!selection.ok || selection.value.root !== p.root) return blocked();
  check.stage = "approvals";
  const source = p.publishedPlan ? reviewSource(p, endpoint, runner) : undefined;
  if (p.publishedPlan && (!source || !checkpoint || !host.reviewCurrent)) return blocked();
  const policy = source ? publishedPolicy(source.plan) : planningRefusal;
  deps.checkPlanning = policy;
  const plan = await approvedPlan(rpc, p, step.prompts, source);
  check.stage = "checkout";
  const approved = checkPlanningCommit(plan, head, runner, recovered ? { policy, pickup: p, sha: recovered } : { policy });
  if (!approved.ok) return blocked(approved.reason);
  const request = { request: { mode: "review", name: spec }, revision, cwd, legacyProjectDir: p.original, skill } as const;
  let orientation: string | undefined;
  if (!p.orientation) {
    check.stage = "orientation";
    // runCodexEntry records orientation even for an idle successor.
    const first = await verifyPickup(rpc, p, "orient");
    if (!first.ok) return blocked(first.reason);
    const expected = { ...p, orientation: first.value };
    await reviewerTurns(rpc, expected);
    const oriented = await runCodexEntry(request, deps);
    if (!oriented.ok) return blocked(oriented.reason);
    if (!isDeepStrictEqual(pendingPickup(file), expected)) return blocked();
    p.orientation = first.value;
    orientation = oriented.value;
  }
  const reservationCurrent = () => isDeepStrictEqual(pendingPickup(file), p) && (!host.reviewCurrent || host.reviewCurrent());
  const current = async () => {
    check.stage = "reservation";
    if (!reservationCurrent()) return false;
    check.stage = "approvals";
    if (source && !isDeepStrictEqual(source, reviewSource(p, endpoint, runner))) return false;
    if (!isDeepStrictEqual(await approvedPlan(rpc, p, step.prompts, source), plan)) return false;
    return isDeepStrictEqual(await check.installed("catalog-recheck", rpc, p, skill), selection);
  };
  const result = await replayPanel(step, p, {
    checkpoint, recovered, endpoint, runner, reservationCurrent, current, rpc, check,
    bridge: ports => runReviewBridge(request, deps, ports),
    save: draft => checkPlanningCommit(plan, head, runner, { policy }).ok
      ? saveReview(p, runner, draft, "codex", host.reviewCurrent && reservationCurrent) : stopped,
  });
  return { ...result, orientation };
}
