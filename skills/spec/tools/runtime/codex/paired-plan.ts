import { hostname } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { JOIN_MAX_OPS, newSpecPlan, previewJoin } from "../../commands/join";
import { managedBoard, type ManagedBoardRequest, type ManagedBoardResult } from "../../commands/managed-board";
import { managedJoin, verifyJoinRefs, type ManagedJoinRequest, type ManagedJoinResult } from "../../commands/managed-join";
import { pinnedPlan } from "../../commands/managed-plan-edit";
import { isOffered } from "../../core/people";
import { fullCommit } from "../../core/commit";
import { systemGitSeams, type GitSeams } from "../../core/git-seams";
import type { FileChange, Tip } from "../../core/land-on-ref";
import type { Result } from "../../core/result";
import { systemAsyncRunner, type AsyncRunner } from "../../core/run";
import { SPEC_NAME } from "../../launch/title";
import { validateRecordDoc } from "../../plan/kinds";
import { planIntentRunner } from "../../plan/plan-intents";
import { readWritablePlan, type JoinedPlan } from "../../plan/state-source";
import { ghClient } from "../../pr/gh";
import { serializeDoc } from "../../record/document";
import { META_PATH, RECORD_LAYOUT } from "../../record/layout";
import { UNREADABLE } from "../../record/outbox";
import { planWrites } from "../../record/plan-writes";
import { gitRecordPort } from "../../record/ref";
import { openRecordView, recordLayout, viewWith } from "../../record/view";
import type { RecordPlan } from "../../record/write";
import { sessionFactsOf, treeFolder } from "../../sessions/facts";
import type { SessionActor } from "../../sessions/session-doc";
import { withStamp } from "../../sessions/stamp";
import type { ActivePlanSelection } from "../claude/active-plan";
import type { PublishedPin } from "../claude/active-plan-refresh";
import { publishBoardChange } from "./board-publication";
import type { StructureRequest } from "./phase-structure";
import { completedJoinProgress } from "./completed-join";
import type { InstalledSelection } from "./installed-selection";
import type { BoardScope, PairedBoardDeps } from "./paired-board";
import { bindBoardWriter, systemBoardWriter } from "./paired-board-writer";
import { phaseSource, type PhaseSource } from "./phase-structure-source";

type Join = ManagedJoinRequest & { expectedTip: string | null };
type Edit = Extract<ManagedBoardRequest, { action: "plan" }>;
export type PairedPlan = Join | Edit;
interface Transition {
  from: number | null; to: number; changes: FileChange[];
  selected?: { phase: string; title: string; task: string; text: string };
}
export type PlanScope = Omit<BoardScope, "operation" | "recovery"> & {
  operation: PairedPlan; transition: Transition; completedJoin?: PublishedPin; structure?: PhaseSource;
};
type Writer = Pick<Extract<Awaited<ReturnType<typeof bindBoardWriter>>, { ok: true }>, "scope" | "bound" | "git">;
type Selection = InstalledSelection | ActivePlanSelection;
type Outcome = ManagedBoardResult | (ManagedJoinResult & { attemptedBy?: SessionActor });
const denied = { ok: false, reason: "confirm the exact spec, source and proposed board change" } as const;
const stale = { ok: false, reason: "board or source changed, refresh the plan before continuing" } as const;

function valid(operation: PairedPlan) {
  const { generation, expectedTip, action } = operation;
  if (typeof generation !== "string" || !generation.trim()
    || (expectedTip !== null && (typeof expectedTip !== "string" || !fullCommit(expectedTip)))) return false;
  if (action === "join") {
    const { spec, main, defaultBranch, originKey } = operation;
    return typeof spec === "string" && SPEC_NAME.test(spec) && typeof main === "string" && fullCommit(main)
      && typeof defaultBranch === "string" && !!defaultBranch.trim() && typeof originKey === "string" && /^[0-9a-f]{64}$/.test(originKey)
      && isDeepStrictEqual(operation, { action, generation, spec, defaultBranch, main, originKey, expectedTip });
  }
  if (action !== "plan" || expectedTip === null) return false;
  const { command, intent } = operation;
  return ["add", "set", "move", "split", "task"].includes(command) && SPEC_NAME.test(intent.spec)
    && planIntentRunner(command)(intent) !== UNREADABLE
    && isDeepStrictEqual(operation, { action, generation, command, intent, expectedTip });
}

function selectedTask(operation: PairedPlan, prior?: JoinedPlan) {
  if (!prior || operation.action !== "plan") return;
  const select = (phase: string | undefined, id: string | undefined) => {
    const source = prior.phases.find(p => p.id === phase);
    const task = source?.tasks.find(t => t.id === id);
    if (source && task) return { phase: source.id, title: source.title, task: task.id, text: task.text };
  };
  if (operation.command === "task" && operation.intent.action !== "add")
    return select(operation.intent.phase, operation.intent.task);
  if (operation.command === "move" && operation.intent.tasks.length === 1)
    return select(operation.intent.from, operation.intent.tasks[0]);
}

async function preview(writer: Writer, operation: PairedPlan, tip: Tip, now: Date, asyncRunner: AsyncRunner): Promise<Result<Transition>> {
  const { git, scope: { cwd, holder, own } } = writer;
  const port = gitRecordPort(git);
  if (!port) return stale;
  const current = port.fetchTip();
  if ("reason" in current) return { ok: false, reason: "cannot verify the current board. " + current.reason };
  if (!isDeepStrictEqual(current, tip)) return stale;
  const view = openRecordView(port, tip);
  if (!view.ok || (tip.kind === "at" && recordLayout(view.value) !== RECORD_LAYOUT)) return stale;
  const facts = sessionFactsOf(git, own, treeFolder(git, cwd), hostname());
  if (!facts?.branch || facts.who !== holder.user || facts.host !== holder.host) return stale;
  const spec = operation.action === "join" ? operation.spec : operation.intent.spec;
  const prior = readWritablePlan(view.value, spec);
  let plan: RecordPlan;
  if (operation.action === "join") {
    const { main, defaultBranch: branch } = operation;
    if (!verifyJoinRefs(git, operation, main).ok || (prior && prior.spec.joinedFrom !== main)) return stale;
    const prepared = await previewJoin({ git, branch, spec, gh: ghClient(cwd, writer.bound.runner) }, { asyncRunner, now: () => now });
    if (!prepared.ok) return prepared;
    const { planned } = prepared.value;
    if (planned.spec.joinedFrom !== main || planned.left.length || !isOffered(planned.spec.owner, holder.user)) return stale;
    plan = newSpecPlan(prepared.value.planned, "join", () => {});
  } else {
    plan = pinnedPlan(operation, facts, now, () => undefined);
  }
  const result = withStamp(plan, () => facts, now)(view.value);
  if ("refused" in result) return { ok: false, reason: result.refused };
  const from = prior?.spec.planVersion ?? null;
  if ("unchanged" in result) return from === null ? stale : { ok: true, value: { from, to: from, changes: [] } };
  const writes = planWrites(view.value, result.ops, validateRecordDoc, result.alongside, operation.action === "join" ? JOIN_MAX_OPS : undefined);
  if (writes.kind !== "planned") return stale;
  const after = readWritablePlan(viewWith(view.value, writes.changes), spec);
  if (!after || after.spec.planVersion !== (from ?? 0) + 1) return stale;
  const changes = tip.kind === "absent"
    ? [{ path: META_PATH, text: serializeDoc({ layout: RECORD_LAYOUT }) }, ...writes.changes] : writes.changes;
  const selected = selectedTask(operation, prior);
  return { ok: true, value: { from, to: after.spec.planVersion, changes, ...(selected && { selected }) } };
}

function approvedWrites(tip: Tip, approved: Transition): GitSeams {
  return { recordPorts(git) {
    const ports = systemGitSeams.recordPorts(git);
    if (!ports) return;
    const { port } = ports;
    return { read: ports.read, port: {
      ...port,
      fetchTip() {
        const fresh = port.fetchTip();
        return "reason" in fresh || isDeepStrictEqual(fresh, tip) ? fresh : { kind: "failed", reason: stale.reason };
      },
      commit(base, changes, message) {
        if (!isDeepStrictEqual(base, tip) || !isDeepStrictEqual(changes, approved.changes)) return stale;
        return port.commit(base, changes, message);
      },
    } };
  } };
}

type PlanDeps = PairedBoardDeps & {
  asyncRunner?: AsyncRunner;
  proposedAt?: string;
  completedJoin?: true | { socket: string[] };
  structure?: { request: StructureRequest; current(): boolean };
};

async function proposal(input: Selection, request: PairedPlan, deps: PlanDeps) {
  const operation = structuredClone(request);
  const { proposedAt } = deps;
  if (!valid(operation)) return denied;
  const stamp = proposedAt === undefined ? undefined : new Date(proposedAt);
  if (stamp && (!Number.isFinite(stamp.getTime()) || stamp.toISOString() !== proposedAt)) return stale;
  const writer = "kind" in input ? (await import("../claude/active-plan")).selectedActivePlan(input, operation)
    : await bindBoardWriter(input, ["spec", "spec-execute", "spec-review", "spec-update", "spec-handoff"], deps);
  if (!writer) return denied;
  if (!writer.ok) return writer;
  const asyncRunner = deps.asyncRunner ?? systemAsyncRunner;
  const live = writer.bound.now();
  const now = stamp ?? live;
  if (now > live) return stale;
  const tip: Tip = operation.expectedTip === null ? { kind: "absent" } : { kind: "at", sha: operation.expectedTip };
  const transition = await preview(writer, operation, tip, now, asyncRunner);
  if (!transition.ok) return transition;
  const scope: PlanScope = { ...writer.scope, operation, transition: transition.value };
  if (deps.completedJoin) {
    const source = completedJoinProgress(writer.git, scope, operation, deps.completedJoin);
    if (!source) return stale;
    scope.completedJoin = source.pin;
    writer.bound.readJoinedProgress = source.read;
  }
  let currentSource: (() => boolean) | undefined;
  if (deps.structure) {
    const source = await phaseSource(writer.git, scope, writer.bound.readJoinedProgress);
    if (!source.ok) return source;
    scope.structure = source.details;
    currentSource = source.current;
    writer.bound.readJoinedProgress = source.read;
  }
  return { ok: true, scope, writer, asyncRunner, now, tip, currentSource } as const;
}

export async function previewPairedPlan(input: Selection, request: PairedPlan, deps: PlanDeps = systemBoardWriter): Promise<Result<PlanScope>> {
  try {
    const prepared = await proposal(input, request, deps);
    return prepared.ok ? { ok: true, value: prepared.scope } : prepared;
  } catch { return stale; }
}

export async function runPairedPlan(input: Selection, request: PairedPlan,
  authorize: (scope: PlanScope) => Promise<Result<true>>,
  deps: PlanDeps = systemBoardWriter): Promise<Outcome> {
  try {
    if (typeof authorize !== "function") return denied;
    const prepared = await proposal(input, request, deps);
    if (!prepared.ok) return prepared;
    const { scope: intended, writer, asyncRunner, now, tip } = prepared;
    const { operation, transition } = intended;
    const { cwd, own, holder } = writer.scope;
    const scope = structuredClone(intended);
    const { structure } = deps;
    if (structure) {
      const { currentSource } = prepared;
      if (operation.action !== "plan" || !currentSource || transition.from === null) return stale;
      const result = await publishBoardChange(writer, {
        request: structure.request, now, expectedTip: operation.expectedTip, generation: operation.generation,
        planVersion: transition.from, current: () => structure.current() && currentSource(),
        async approve(change) {
          if (!isDeepStrictEqual(change.changes, transition.changes)) return denied;
          const approved = await authorize(scope);
          return isDeepStrictEqual(scope, intended) ? approved : denied;
        },
      });
      if (!result.ok) return result;
      return result.value.kind === "landed" ? { ...result, value: result.value } : stale;
    }
    const approved = await authorize(scope);
    if (approved?.ok !== true || approved.value !== true || !isDeepStrictEqual(scope, intended)) return denied;
    const bound = { ...writer.bound, now: () => now, seams: approvedWrites(tip, transition) };
    if (operation.action === "plan") return await managedBoard(cwd, operation, bound);
    const { expectedTip, ...join } = operation;
    const result = await managedJoin(cwd, join, {
      ...bound, asyncRunner,
      authorize: target => isDeepStrictEqual(target, { ...join, projectDir: cwd, own }) ? { ok: true, value: true } : denied,
    });
    return result.attemptedSha ? { ...result, attemptedBy: { ref: own, host: holder.host } } : result;
  } catch {
    return { ok: false, reason: "cannot confirm the board transition, inspect the record and default branch before retrying" };
  }
}
