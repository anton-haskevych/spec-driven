import { hostname } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { managedBoard, type ManagedBoardDeps, type ManagedBoardResult } from "../../commands/managed-board";
import { fullCommit } from "../../core/commit";
import { authorName, gitAt, gitCommonDir } from "../../core/git";
import type { Result } from "../../core/result";
import type { TaskIntent } from "../../plan/ops/task";
import { readPlansAt } from "../../plan/read-plans";
import { readWritablePlan, type JoinedPlan } from "../../plan/state-source";
import { RECORD_LAYOUT } from "../../record/layout";
import { recordLayout } from "../../record/view";
import { readSessionDoc, sessionDocPath, type SessionActor } from "../../sessions/session-doc";
import { canStamp } from "../../sessions/stamp";
import { sameSession } from "../identity";
import { resolveIdentity } from "../resolve-identity";
import { GENERATION } from "../writer-contract";
import { resolveEdit, type BoardRequest } from "./board-invocation-target";
import { parseCoordinationRequest } from "./coordination-request";
import { clearQueue } from "./field-request-guard";

type Edit = Extract<BoardRequest, { action: "edit" }>;
type Pin = { generation: string; expectedTip: string };
type TaskEdit = Pin & { action: "plan"; command: "task"; intent: Extract<TaskIntent, { action: "edit" }> };
export interface TaskEditScope {
  cwd: string;
  actor: SessionActor;
  who: string;
  planVersion: number;
  previousText: string;
  operation: TaskEdit;
}

export function boardActionRoute(argv: readonly string[]): Edit | undefined {
  if (!Array.isArray(argv) || argv.length > 7 || argv[0] !== "update" || argv[2] !== "edit") return;
  const args = [...argv];
  if (args.some(arg => typeof arg !== "string" || !arg.isWellFormed() || arg.includes("\0"))) return;
  const route = parseCoordinationRequest(args);
  if (route?.kind === "board" && route.stage === "question" && route.request.action === "edit") return route.request;
}

export function resolveTaskEdit(request: Edit, plan: JoinedPlan, pin: Pin): TaskEdit | undefined {
  const edit = resolveEdit(request, plan, pin.generation, pin.expectedTip);
  if (edit?.action === "plan" && edit.command === "task" && edit.intent.action === "edit") {
    return { ...edit, intent: edit.intent };
  }
}

const stale = { ok: false, reason: "Refresh the live joined plan and registration before editing this task." } as const;
const denied = { ok: false, reason: "Confirm the exact task edit as the registered caller." } as const;

function caller(deps: ManagedBoardDeps) {
  if (deps.own.source.runtime !== "codex" || !deps.env.CODEX_THREAD_ID) return;
  const sources = deps.installations.map(item => item.source);
  const identity = resolveIdentity({ binding: deps.own, env: deps.env, sources });
  if (identity.ok) return structuredClone(identity.value);
}

function reviewScope(request: Edit, target: Pin & { cwd: string }, deps: ManagedBoardDeps): TaskEditScope | undefined {
  const { cwd, expectedTip, generation } = target;
  const ref = caller(deps);
  if (!ref || !fullCommit(expectedTip) || !GENERATION.test(generation)) return;
  const git = gitAt(cwd, deps.runner);
  const common = gitCommonDir(git);
  if (!common.ok || !clearQueue(common.value)) return;
  const now = deps.now();
  const { record, pending } = readPlansAt(cwd, deps, now);
  if (pending || record.kind !== "read" || !record.live) return;
  const { view } = record;
  if (view.tip.kind !== "at" || view.tip.sha !== expectedTip || recordLayout(view) !== RECORD_LAYOUT) return;
  const plan = readWritablePlan(view, request.spec);
  const registration = readSessionDoc(view.doc(sessionDocPath(ref))).doc;
  const actor = { ref, host: hostname() };
  const who = authorName(git);
  if (!plan || plan.spec.layout !== RECORD_LAYOUT || registration?.spec !== request.spec
    || !who || !canStamp(view, { ...actor, who }, now)) return;
  const operation = resolveTaskEdit(request, plan, { generation, expectedTip });
  if (!operation) return;
  const { phase, task, text } = operation.intent;
  const prior = plan.phases.find(p => p.id === phase)?.tasks.find(t => t.id === task);
  if (!prior || prior.text === text) return;
  return { cwd, actor, who, planVersion: plan.spec.planVersion, previousText: prior.text, operation };
}

export async function runBoardAction(argv: readonly string[], target: Pin & { cwd: string },
  authorize: (scope: TaskEditScope) => Promise<Result<true>>, deps: ManagedBoardDeps): Promise<ManagedBoardResult> {
  try {
    const request = boardActionRoute(argv);
    if (!request || typeof authorize !== "function") return denied;
    const intended = reviewScope(request, target, deps);
    if (!intended) return stale;
    const scope = structuredClone(intended);
    const approval = await authorize(scope);
    const current = caller(deps);
    if (approval?.ok !== true || approval.value !== true || !isDeepStrictEqual(scope, intended)
      || !current || !sameSession(current, intended.actor.ref)) return denied;
    return await managedBoard(intended.cwd, intended.operation, deps);
  } catch {
    return { ok: false, reason: "Cannot confirm this task edit. Check the board before retrying." };
  }
}
