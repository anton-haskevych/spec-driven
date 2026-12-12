import { existsSync, readdirSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../board/load";
import { readIfPresent } from "../claims/atomic-file";
import { previewClaim, type ManagedClaimDeps, type Reservation } from "../claims/managed";
import { matchingMirror } from "../claims/managed-owner";
import { finishClaim, openClaimStore, publishClaim } from "../claims/managed-store";
import { readHolder } from "../claims/remote";
import { sameHolder } from "../claims/remote-payload";
import { isPhaseId } from "../context/request";
import { isGateItem } from "../core/gate";
import { gitAt, stateDir, type Git } from "../core/git";
import { recordPortsOf } from "../core/git-seams";
import { noteBody } from "../core/handoff-note";
import type { Tip } from "../core/land-on-ref";
import { isOffered } from "../core/people";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import { checkEvidence } from "../phases/tick";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath, validateRecordDoc } from "../plan/kinds";
import { noteEdit } from "../plan/ops/phase-state";
import { tickPlan } from "../plan/ops/tick";
import { readWritablePlan, type JoinedPlan } from "../plan/state-source";
import { loadSettings } from "../playbook/settings";
import { approvalEvidence, approvalOf } from "../questions/gate";
import { isPlainObject } from "../record/document";
import { NOTES_LAYOUT } from "../record/layout";
import type { RecordPort } from "../record/ref";
import type { RecordView } from "../record/view";
import { writeRecord, type RecordPlan } from "../record/write";
import { sameSession } from "../runtime/identity";
import { writerSessionRefusal } from "../runtime/writer-state";
import type { BoardSession } from "../sessions/board-writer";
import { sessionFactsOf, treeFolder } from "../sessions/facts";
import { readActor, sameActor, type SessionActor } from "../sessions/session-doc";
import { withStamp } from "../sessions/stamp";
import type { FieldWriteDeps, FieldWritten } from "./spec-field-write";

type Tick = { action: "tick"; task: string; evidence?: string };
type Note = { action: "note"; note: string | null };
export interface ProgressTarget {
  spec: string;
  phase: string;
  expected: Reservation;
  phaseVersion: string;
}
export type ProgressRequest = (Tick | Note) & ProgressTarget;

export interface ProgressRecovery {
  file: string;
  text: string;
  check(port: RecordPort, tip: Tip): { unchanged: true } | { kind: "failed"; reason: string } | undefined;
}
export type ProgressDeps = FieldWriteDeps & Partial<Pick<ManagedClaimDeps, "holder" | "read">> & {
  boardSession: BoardSession;
  recovery?: ProgressRecovery;
};
type Written = Extract<FieldWritten, { kind: "landed" | "unchanged" }>;
type Edit = ReturnType<RecordPlan>;
type PhaseEdit = (ctx: ProgressContext, plan: JoinedPlan, phase: PhaseDoc, view: RecordView) => Edit;

export interface ProgressContext {
  git: Git;
  inputs: RuntimeBoardInputs;
  request: ProgressTarget;
  actor: SessionActor;
  tree: string;
  at: string;
  head: string;
  branch: string;
  verifyCode: boolean;
}

function noteChange(ctx: ProgressContext, phase: PhaseDoc, request: Note, raw: unknown): Edit {
  const { spec } = ctx.request;
  const { actor, at } = ctx;
  if (request.note !== null && (typeof request.note !== "string" || !noteBody(request.note))) {
    return { refused: "empty hand-off note, use an explicit clear" };
  }
  if (phase.handoff) {
    if (!Number.isFinite(Date.parse(phase.handoff.at))) return { refused: "unreadable hand-off time" };
    if (!isPlainObject(raw) || !isPlainObject(raw.handoff)) return { refused: "unreadable hand-off note" };
    const by = readActor(raw.handoff.actor);
    if ("actor" in raw.handoff && (!by || !isDeepStrictEqual(raw.handoff.actor, by) || by.ref.id !== phase.handoff.by)) {
      return { refused: "conflicting hand-off attribution" };
    }
    if (request.note === null && !isDeepStrictEqual(raw.handoff, { ...phase.handoff, ...(by && { actor: by }) })) {
      return { refused: "cannot safely clear an extended hand-off note" };
    }
  }
  const edit = noteEdit({ spec, phase: phase.id, at, by: actor.ref.id, note: request.note ?? undefined })(phase);
  if ("refused" in edit) return edit;
  if ("unchanged" in edit) return { unchanged: true };
  const handoff = edit.phase.handoff ? { ...edit.phase.handoff, actor } : null;
  const path = phaseDocPath(spec, phase.id);
  return { ops: [{ op: "update", path, patch: { handoff } }], message: "record: note " + spec + " " + phase.id };
}

function tickChange(ctx: ProgressContext, plan: JoinedPlan, phase: PhaseDoc, view: RecordView, request: Tick): Edit {
  const { spec } = ctx.request;
  const { actor, at, tree } = ctx;
  const task = phase.tasks.find((t) => t.id === request.task);
  if (!task || plan.phases.some((p) => p !== phase && p.tasks.some((t) => t.id === request.task))) {
    return { refused: "task must belong uniquely to the claimed phase" };
  }
  if (request.evidence !== undefined && (typeof request.evidence !== "string" || !request.evidence.trim())) {
    return { refused: "invalid task evidence" };
  }
  let evidence = request.evidence;
  if (task.gate || isGateItem(task.text)) {
    const approval = approvalOf(plan, phase.id, task.id);
    if (!approval || evidence !== undefined) return { refused: "record the approval on the gate question before ticking" };
    evidence = approvalEvidence(approval);
  } else if (phase.code) {
    ctx.verifyCode = true;
    evidence = ctx.head + " on origin/" + ctx.branch + (evidence ? " · " + evidence : "");
  } else {
    const reason = checkEvidence(phase, task.text, evidence);
    if (reason) return { refused: reason };
  }
  if (!evidence) return { refused: "task evidence required" };
  if (task.done && (!task.doneBySession || !sameActor(task.doneBySession, actor) || task.evidence !== evidence)) {
    return { refused: "task already closed with different attribution or evidence" };
  }
  return tickPlan({ spec, phase: phase.id, task: task.id, actor, session: actor.ref.id, tree, at, evidence })(view);
}

function progressPlan(ctx: ProgressContext, edit: PhaseEdit): RecordPlan {
  const { request } = ctx;
  return (view) => {
    const path = phaseDocPath(request.spec, request.phase);
    const plan = readWritablePlan(view, request.spec);
    const phase = plan?.phases.find((p) => p.id === request.phase);
    if (!plan || !phase || plan.spec.layout < NOTES_LAYOUT) return { refused: "joined phase with board notes required" };
    if (!isOffered(plan.spec.owner, request.expected.remote?.holder.user ?? "")) return { refused: "spec assigned to someone else" };
    if (!request.phaseVersion || view.version(path) !== request.phaseVersion) {
      return { refused: "phase changed, reread progress before retrying" };
    }
    return edit(ctx, plan, phase, view);
  };
}

async function verifyClaim(dir: string, request: ProgressTarget, deps: ProgressDeps): Promise<Result<{
  pair: Reservation; head: string; branch: string; inputs: RuntimeBoardInputs;
}>> {
  const { holder, read, runner, boardSession: { own, verifyLease, sources } } = deps;
  const { spec, phase, expected } = request;
  if (!holder || !read || !isPhaseId(phase) || !loadSettings(dir).board.record) {
    return { ok: false, reason: "progress requires active board and phase claim readers" };
  }
  const observed = await read();
  if (!observed.ok) return observed;
  const reason = writerSessionRefusal(gitAt(dir, runner), {
    projectDir: dir, sources, own, snapshot: observed.value.snapshot, rollback: false,
  });
  if (reason) return { ok: false, reason };
  const current = await previewClaim(dir, { action: "release", spec, phase }, {
    own, holder, runner, verifyLease, read: async () => observed, now: () => deps.now().toISOString(),
  });
  if (!current.ok) return current;
  const { local, remote } = current.value;
  const trees = observed.value.worktrees.filter((t) => t.path === dir);
  const tree = trees[0];
  if (!local || !remote || !isDeepStrictEqual(current.value, expected) || !matchingMirror(local, remote, holder)
    || !sameSession(local.claim.ref, own) || local.claim.workspace !== dir || trees.length !== 1 || !tree
    || tree.detached || tree.prunable || !tree.branch || tree.branch !== local.claim.branch) {
    return { ok: false, reason: "progress requires this session's exact local and origin phase claim" };
  }
  return { ok: true, value: { pair: current.value, head: tree.head, branch: tree.branch, inputs: observed.value } };
}

function verifyCheckout(ctx: ProgressContext, verifyClaim: BoardSession["verifyLease"], recovery?: ProgressRecovery): Result<true> {
  const { git, head, branch, request: { expected }, actor } = ctx;
  if (ctx.verifyCode) {
    const ref = "refs/heads/" + branch;
    const tip = git.out(["ls-remote", "--refs", "origin", ref], NETWORK);
    if (!tip.ok || tip.value !== head + "\t" + ref) return { ok: false, reason: "publish the exact code commit before ticking" };
  }
  const verified = verifyClaim();
  if (!verified.ok) return verified;
  const current = git.out(["branch", "--show-current"]);
  const commit = git.out(["rev-parse", "HEAD"]);
  if (!current.ok || current.value !== branch || !commit.ok || commit.value !== head
    || !expected.remote || !sameHolder(readHolder(git, actor.host), expected.remote.holder)) {
    return { ok: false, reason: "progress checkout or holder changed" };
  }
  const queue = stateDir(git, "outbox");
  if (!queue.ok) return queue;
  const entries = existsSync(queue.value) ? readdirSync(queue.value) : [];
  const only = entries.length === 1 && entries[0];
  const clear = recovery ? only && join(queue.value, only) === recovery.file && readIfPresent(recovery.file) === recovery.text
    : entries.length === 0;
  if (!clear) {
    return { ok: false, reason: "reconcile pending board changes before progress" };
  }
  return { ok: true, value: true };
}

async function writeProgress(ctx: ProgressContext, deps: ProgressDeps, boardSession: BoardSession, edit: PhaseEdit): Promise<Result<Written>> {
  const { git, tree, actor, at } = ctx;
  const ports = recordPortsOf(git, deps);
  const facts = sessionFactsOf(git, actor.ref, tree, actor.host);
  if (!ports || !facts || facts.branch !== ctx.branch || facts.who !== ctx.request.expected.remote?.holder.user) {
    return { ok: false, reason: "missing or changed progress writer" };
  }
  const plan = withStamp(progressPlan(ctx, edit), () => facts, new Date(at));
  const written = await writeRecord(ports.port, view => deps.recovery?.check(ports.port, view.tip) ?? plan(view),
    { validate: validateRecordDoc, boardSession });
  switch (written.kind) {
    case "landed": {
      const verified = boardSession.verifyLease();
      if (!verified.ok) return { ok: false, reason: "progress landed at " + written.tip + ", reconcile ownership. " + verified.reason };
      return { ok: true, value: { kind: "landed", sha: written.tip, notes: [] } };
    }
    case "unchanged": {
      const verified = boardSession.verifyLease();
      return verified.ok ? { ok: true, value: { kind: "unchanged", notes: [] } } : verified;
    }
    case "conflict": return { ok: false, reason: written.path + " changed" };
    case "invalid": return { ok: false, reason: written.problems.join(", ") };
    case "offline": return { ok: false, reason: "progress unconfirmed, verify origin before retrying" };
    default: return { ok: false, reason: written.reason };
  }
}

export async function writeManagedProgress(dir: string, request: ProgressRequest, deps: ProgressDeps): Promise<Result<Written>> {
  const keys = ["generation", "action", "spec", "phase", "expected", "phaseVersion",
    ...(request.action === "note" ? ["note"] : ["task", "evidence"])];
  if (Object.keys(request).some((key) => !keys.includes(key))) return { ok: false, reason: "unsupported progress fields" };
  return withProgressClaim(dir, request, deps, (ctx, plan, phase, view) => {
    if (request.action === "note") return noteChange(ctx, phase, request, view.doc(phaseDocPath(request.spec, phase.id)));
    if (request.action !== "tick") return { refused: "expected a task" };
    return tickChange(ctx, plan, phase, view, request);
  });
}

export async function withProgressClaim(dir: string, request: ProgressTarget, deps: ProgressDeps, edit: PhaseEdit): Promise<Result<Written>> {
  const current = await verifyClaim(dir, request, deps);
  if (!current.ok) return current;
  const git = gitAt(dir, deps.runner);
  const { boardSession } = deps;
  const { spec, phase } = request;
  const { pair, head, branch } = current.value;
  const ctx: ProgressContext = {
    git, request, tree: treeFolder(git, dir), head, branch, verifyCode: false, inputs: current.value.inputs,
    actor: { ref: boardSession.own, host: hostname() }, at: deps.now().toISOString(),
  };
  const store = openClaimStore(git, { action: "take", spec, phase }, pair, boardSession.verifyLease);
  if (!store.ok) return store;
  try {
    const owned = { kind: "already-yours" } as const;
    const verified = publishClaim(store.value, owned);
    if (!verified.ok) return verified;
    const stillOwned = (): Result<true> => {
      const held = finishClaim(store.value, owned, verified.value);
      return held.ok ? { ok: true, value: true } : held;
    };
    return await writeProgress(ctx, deps, { ...boardSession, verifyLease: () => verifyCheckout(ctx, stillOwned, deps.recovery) }, edit);
  } finally {
    store.value.lock.release();
  }
}
