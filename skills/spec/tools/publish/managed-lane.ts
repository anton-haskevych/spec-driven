import { isDeepStrictEqual } from "node:util";
import type { LaneClaims } from "./managed-lane-scope";
import { sameHolder } from "../claims/remote-payload";
import type { OwnershipDeps } from "../commands/managed-ownership";
import { gitAt, type Git } from "../core/git";
import type { Result } from "../core/result";
import { sameSession } from "../runtime/identity";
import { withWorkspaceLease, type VerifyLease } from "../workspaces/coordination";
import { contains, fetchLane, laneCandidate, laneGates, laneTips, pushLaneTips, type LaneTips } from "./managed-lane-git";
import { checkLane, type LaneCommands } from "./managed-lane-checks";
import { laneAttempt, type LaneDecision, type LaneQuestion } from "./managed-lane-attempt";
import { cleanLane, laneScope, verifyLaneOwner, type LaneRequest, type LaneScope } from "./managed-lane-scope";

export type { LaneRequest };

export interface PreparedLane {
  request: LaneRequest;
  tips: LaneTips;
  gates: string[];
}

type SnapshotScope = Pick<LaneScope, "spec" | "defaultBranch" | "specDir" | "handoffFiles"> & { board: boolean; docs: "main" };

type LaneOwner = OwnershipDeps & Pick<LaneClaims, "helpers">;
export interface LaneDeps extends LaneOwner {
  commands: LaneCommands;
  decision: LaneDecision;
  preparePublication?(git: Git, scope: SnapshotScope): Result<{ main: string; publish?: string }>;
}

export interface LanePublication {
  kind: "published" | "reconciled";
  tips: LaneTips;
  claim: "retained";
}

interface Context {
  dir: string;
  git: Git;
  claims: LaneClaims;
  scope: LaneScope;
  request: LaneRequest;
}

function laneClaims(deps: LaneOwner, verify: VerifyLease): LaneClaims {
  return {
    get own() { return deps.own; },
    get holder() { return deps.holder; },
    runner: deps.runner, helpers: deps.helpers,
    read: () => deps.read(),
    now: () => deps.now(),
    verifyLease() {
      const held = verify();
      if (!held.ok) return held;
      const writer = deps.verifyWriter(verify);
      return writer.ok ? verify() : writer;
    },
  };
}

async function withLane<T>(
  dir: string, input: LaneRequest, deps: LaneOwner, run: (context: Context) => Promise<Result<T>>,
): Promise<Result<T>> {
  try {
    const request = structuredClone(input);
    return await withWorkspaceLease(dir, deps.runner, async (verify) => {
      const dates = request.mergeDate && { GIT_AUTHOR_DATE: request.mergeDate, GIT_COMMITTER_DATE: request.mergeDate };
      const git = gitAt(dir, { run: (argv, options) => deps.runner.run(argv, {
        ...options, env: { ...options?.env, ...(argv.includes("commit-tree") && dates), GIT_NO_REPLACE_OBJECTS: "1" },
      }) });
      const claims = laneClaims(deps, verify);
      const writer = claims.verifyLease();
      if (!writer.ok) return writer;
      const clean = cleanLane(git, request);
      if (!clean.ok) return clean;
      const scope = laneScope(git, dir, request, new Date(claims.now()));
      if (!scope.ok) return scope;
      const owner = await verifyLaneOwner(dir, request, scope.value, claims);
      if (!owner.ok) return owner;
      return run({ dir, git, claims, scope: scope.value, request });
    });
  } catch {
    return { ok: false, reason: "merge-back interrupted, reconcile the checkout and origin before retrying" };
  }
}

async function verifyBoundary(context: Context, expected: LaneTips): Promise<Result<true>> {
  const { dir, git, scope, claims, request } = context;
  const observed = await verifyLaneOwner(dir, request, scope, claims);
  if (!observed.ok) return observed;
  const tips = laneTips(git, scope, request);
  if (!tips.ok) return tips;
  if (!isDeepStrictEqual(tips.value, expected)) return { ok: false, reason: "origin moved, prepare the lane again" };
  const pending = scope.readBoard();
  if (!pending.ok) return pending;
  if (pending.value) return { ok: false, reason: "board change #" + pending.value.n + " is " + pending.value.state };
  const owner = request.expected.remote;
  if (!owner || !sameHolder(owner.holder, claims.holder) || !sameSession(owner.document.claim.ref, claims.own)) {
    return { ok: false, reason: "lane owner changed during verification" };
  }
  const clean = cleanLane(git, request);
  return clean.ok ? claims.verifyLease() : clean;
}

function planLane(context: Context): Result<PreparedLane> {
  const { git, scope, request } = context;
  const read = laneTips(git, scope, request);
  if (!read.ok) return read;
  const tips = read.value;
  const fetched = fetchLane(git, scope, tips, request.head);
  if (!fetched.ok) return fetched;
  const candidate = laneCandidate(git, request.head, tips, context.claims.holder.user);
  if (!candidate.ok) return candidate;
  const next = { ...request, head: candidate.value };
  const gates = laneGates(git, next, tips, scope);
  if (!gates.ok) return gates;
  return { ok: true, value: { request: next, tips, gates: gates.value } };
}

// A fixed merge date makes the reviewed candidate reproducible across turns.
function laneReview(context: Context, lane: PreparedLane) {
  const { git, scope, request } = context;
  const tree = git.out(["rev-parse", "--verify", lane.request.head + "^{tree}"]);
  const diff = git.run(["diff", "--no-ext-diff", "--no-renames", "--name-only", "-z", request.head, lane.request.head]);
  if (!tree.ok || diff.code) return;
  return { branch: scope.branch, specBranch: scope.specBranch, head: request.head,
    candidate: lane.request.head, tree: tree.value, changes: diff.stdout.split("\0").filter(Boolean), tips: { ...lane.tips }, gates: [...lane.gates] };
}

export type LaneReview = NonNullable<ReturnType<typeof laneReview>>;
type ApproveLane = (review: LaneReview) => boolean | Promise<boolean>;
const unverified = { ok: false, reason: "Cannot verify the exact merge-back proposal. Review the lane again." } as const;

export function reviewManagedLane(dir: string, input: LaneRequest, deps: LaneOwner): Promise<Result<LaneReview>> {
  return withLane<LaneReview>(dir, input, deps, async context => {
    const plan = planLane(context);
    if (!plan.ok) return plan;
    const review = laneReview(context, plan.value);
    if (!review) return unverified;
    const ready = await verifyBoundary(context, plan.value.tips);
    return ready.ok ? { ok: true, value: review } : ready;
  });
}

async function prepare(context: Context, approve?: ApproveLane): Promise<Result<PreparedLane>> {
  const plan = planLane(context);
  if (!plan.ok) return plan;
  const { request: next, tips } = plan.value;
  if (approve) {
    const review = laneReview(context, plan.value);
    if (!review || await approve(review) !== true) return unverified;
  }
  const ready = await verifyBoundary(context, tips);
  if (!ready.ok) return ready;
  if (next.head !== context.request.head) {
    const advanced = context.git.out(["merge", "--ff-only", "--no-overwrite-ignore", "--no-autostash", next.head]);
    if (!advanced.ok) return advanced;
    const checked = cleanLane(context.git, next);
    if (!checked.ok) return checked;
  }
  return plan;
}

export function prepareManagedLane(dir: string, input: LaneRequest, deps: LaneOwner, approve?: ApproveLane): Promise<Result<PreparedLane>> {
  return withLane(dir, input, deps, context => prepare(context, approve));
}

function scopedDocs(context: Context, main: string, target: string): Result<true> {
  const { git, request, scope: { specDir } } = context;
  if (!contains(git, target, main)) return { ok: false, reason: "docs would move origin backwards" };
  const diff = git.run(["diff", "--no-renames", "--name-only", "-z", main, target]);
  const log = git.run(["log", "--cc", "--format=", "--no-renames", "--name-only", "-z", main + ".." + target]);
  if ([diff, log].some((r) => r.code || r.stdout.split("\0").some((p) => p && !p.startsWith(specDir)))) {
    return { ok: false, reason: "docs snapshot changes unrelated files" };
  }
  if (!git.out(["--literal-pathspecs", "diff", "--quiet", target, request.head, "--", specDir]).ok) {
    return { ok: false, reason: "docs snapshot does not match the prepared lane" };
  }
  return { ok: true, value: true };
}

function destination(context: Context, deps: LaneDeps, tips: LaneTips): Result<LaneTips> {
  const { scope, request, git } = context;
  const { head, docs } = request;
  const sent = { lane: head, spec: head, main: tips.main };
  if (docs === "branch") return { ok: true, value: sent };
  if (!deps.preparePublication) return { ok: false, reason: "managed docs publication unavailable" };
  const { spec, specDir, handoffFiles, defaultBranch } = scope;
  const prepared = deps.preparePublication(git, { spec, specDir, handoffFiles, defaultBranch, board: true, docs });
  if (!prepared.ok) return prepared;
  const { main, publish } = prepared.value;
  if (main !== tips.main) return { ok: false, reason: "default branch changed during docs preparation" };
  sent.main = publish ?? main;
  const scoped = scopedDocs(context, main, sent.main);
  if (!scoped.ok) return scoped;
  return { ok: true, value: sent };
}

function verifyGates(context: Context, prepared: PreparedLane): Result<true> {
  const { git, request, scope } = context;
  const { tips } = prepared;
  if (![tips.main, tips.spec, ...(tips.lane === null ? [] : [tips.lane])].every((tip) => contains(git, request.head, tip)) ||
    ![tips.main, tips.spec].every((tip) => contains(git, tip, scope.cutFrom))) {
    return { ok: false, reason: "lane must hold the prepared spec and default branch tips" };
  }
  const gates = laneGates(git, request, tips, scope);
  if (!gates.ok) return gates;
  return isDeepStrictEqual(gates.value, prepared.gates) ? { ok: true, value: true }
    : { ok: false, reason: "missing or stale gates for the prepared lane commit" };
}

const uncertain = { ok: false, reason: "lane publication unconfirmed, keep the claim and verify the original attempt" } as const;

async function send(context: Context, prepared: PreparedLane, deps: LaneDeps): Promise<Result<LanePublication | LaneQuestion>> {
  const { dir, git, scope, request } = context;
  const attempt = laneAttempt(git, scope.branch, prepared, deps.decision);
  if (!attempt) return uncertain;
  if (attempt.pending) {
    const tips = await attempt.confirm();
    if (!tips || !(await verifyBoundary(context, tips)).ok || !attempt.current()) return uncertain;
    return { ok: true, value: { kind: "reconciled", tips, claim: "retained" } };
  }
  const before = await verifyBoundary(context, prepared.tips);
  if (!before.ok) return before;
  const gates = verifyGates(context, prepared);
  if (!gates.ok) return gates;
  const proof = checkLane(git, prepared, dir, deps);
  if (!proof) return { ok: false, reason: "required lane gates did not pass" };
  const result = destination(context, deps, prepared.tips);
  if (!result.ok) return result;
  const to = result.value;
  const ready = await verifyBoundary(context, prepared.tips);
  if (!ready.ok) return ready;
  const reservation = await attempt.reserve({ to, ...proof });
  if (!reservation) return { ok: false, reason: "lane publication requires exact approval" };
  if (reservation !== true) return { ok: true, value: reservation };
  const final = await verifyBoundary(context, prepared.tips);
  if (!final.ok || !attempt.current()) return uncertain;
  const pushed = pushLaneTips(git, scope, prepared.tips, to);
  if (!pushed.ok && pushed.stale && context.claims.verifyLease().ok) attempt.rejected();
  const verified = await verifyBoundary(context, to);
  if (!verified.ok || !attempt.current()) return uncertain;
  return { ok: true, value: { kind: pushed.ok ? "published" : "reconciled", tips: to, claim: "retained" } };
}

export function sendManagedLane(dir: string, input: PreparedLane, deps: LaneDeps): Promise<Result<LanePublication | LaneQuestion>> {
  const prepared = structuredClone(input);
  return withLane(dir, prepared.request, deps, context => send(context, prepared, deps));
}
