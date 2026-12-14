import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import { fullCommit } from "../../core/commit";
import { isGateItem } from "../../core/gate";
import type { Result } from "../../core/result";
import { resolveSpec } from "../../core/spec-folders";
import { terminalWord } from "../../launch/request";
import { checkEvidence } from "../../phases/tick";
import { phaseDocPath } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { approvalEvidence } from "../../questions/gate";
import { openQuestionOn } from "../../questions/on-phase";
import { NOTES_LAYOUT } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { cycleReaders } from "../codex/cycle-readers";
import { fileProgress } from "../codex/file-progress";
import { readEntry } from "../codex/managed-entry-intent";
import { runPairedBoard, type BoardScope } from "../codex/paired-board";
import { publishedJoinedCode } from "../codex/shared-handoff-scope";
import { withManagedEdit } from "../managed-edit";
import { pickupPhase, taskApproval, verifiedTick } from "../task-progress";
import { editCheckout, editRefs, editRegistration } from "../managed-edit-checks";
import type { ClaudePairedDeps } from "./paired-entry";
import { claudeBoardDependencies, observeClaudeClaim } from "./paired-joined";
import { bindClaudeStep, validClaudeDecision, type ClaudeAuthority, type ClaudeDecision,
  type ClaudeStepInput, type ClaudeStepScope } from "./paired-progress-entry";

type TickScope = BoardScope & { operation: Extract<BoardScope["operation"], { action: "tick" }>; recovery?: never };
type Input = ClaudeStepInput & { action: "update"; task: string; evidence?: string };
type Scope = ClaudeStepScope & {
  action: "update"; task: string; item: string; evidence: string; complete: boolean;
} & (
  | { plan: "files"; version: string; paths: string[] }
  | { plan: "joined"; board: TickScope; recordHead: string; main: string }
);
export type ClaudeProgressAuthority = ClaudeAuthority<Scope>;
type Held = NonNullable<Awaited<ReturnType<typeof bindClaudeStep<Scope>>>>;
type Readers = ReturnType<typeof cycleReaders>;
type Updated = { plan: "files" | "joined"; task: string; evidence: string; complete: boolean };
const stale = { ok: false, reason: "Verify the registered Claude pickup and approval for this exact open task." } as const;
const uncertain = { ok: false, reason: "Keep the claim and reconcile task progress and pending changes before continuing." } as const;

export function validClaudeProgress(scope: Scope, decision: ClaudeDecision<Scope>) {
  return scope.receipt.registration.kind === "registered" && scope.plan === scope.confirmation.plan
    && scope.action === "update" && validClaudeDecision(scope, decision);
}

function active(held: Held) {
  return readEntry(held.file + ".handoff") === undefined && held.unchanged();
}

async function updateFiles(held: Held, readers: Readers, { task, evidence, receipt, cwd }: Input): Promise<Result<Updated>> {
  const { git, target, file, proof, op, editDeps, commonScope } = held;
  const progress = fileProgress(git, cwd, target, file, receipt);
  if (!progress || !evidence) return stale;
  const tick = progress.plan(task, evidence);
  if (!tick) return stale;
  const { item, version, complete } = tick;
  const folder = resolveSpec(cwd, target.spec);
  if (typeof folder === "string") return stale;
  const paths = [relative(cwd, join(folder.dir, progress.pointer))];
  if (complete) paths.push(relative(cwd, join(folder.dir, "progress.md")));
  const decision = await held.approve({ ...commonScope, action: "update", plan: "files", task, item, evidence, complete, version, paths });
  if (!decision) return stale;
  const native = await readers(cwd, "claude");
  if (!native.ok) return stale;
  const digest = Bun.CryptoHasher.hash("sha256", JSON.stringify(decision), "hex");
  let attempted = false;
  const result = await withManagedEdit(cwd, op, progress.authorize(proof.proof), { ...editDeps, read: native.value.read },
    () => active(held) && progress.valid(), context => {
      if (context.joined || context.phase !== target.phase || context.folder.name !== target.spec) return stale;
      attempted = true;
      return tick.apply(decision.turn, digest);
    });
  if (!result.ok) return attempted ? uncertain : stale;
  return { ok: true, value: { plan: "files", task, evidence, complete } };
}

async function updateJoined(held: Held, readers: Readers, input: Input, authority: ClaudeProgressAuthority,
  deps?: ClaudePairedDeps): Promise<Result<Updated>> {
  const { selection, holder, target, proof, git, common, commonScope, head, ports } = held;
  const { generation, task, evidence, receipt: { registration }, cwd } = input;
  const { own, claudeRoot: executionPath, revision } = selection;
  const { spec, phase } = target;
  if (registration.kind !== "registered" || target.docs !== "main") return stale;
  const observed = await observeClaudeClaim({ selection, holder, target, generation, entry: proof }, readers);
  if (!observed?.ok) return stale;
  const { inputs, expected } = observed.value;
  const { record } = inputs.plans;
  if (record.kind !== "read" || !record.live || record.view.tip.kind !== "at") return stale;
  const recordHead = record.view.tip.sha;
  const main = inputs.base.sha;
  const matches = (fresh: RuntimeBoardInputs) => {
    const { record } = fresh.plans;
    return !fresh.plans.pending && record.kind === "read" && record.live && record.view.tip.kind === "at"
      && record.view.tip.sha === recordHead && fresh.base.sha === main && active(held)
      && editRegistration(git, cwd, target, own, holder, registration, record.view)
      && editRefs(git, fresh, target, head) && editCheckout(git, cwd, target, head, fresh, holder);
  };
  if (!matches(inputs)) return stale;
  const records = gitRecordPort(git);
  if (!records) return stale;
  const original = openRecordView(records, { kind: "at", sha: registration.sha });
  const pickup = original.ok ? readWritablePlan(original.value, spec) : undefined;
  const phaseVersion = record.view.version(phaseDocPath(spec, phase));
  const plan = readWritablePlan(record.view, spec);
  const row = plan?.phases.find(p => p.id === phase);
  const item = row?.tasks.find(t => t.id === task);
  const prior = plan && row && pickupPhase(pickup, plan, row, { actor: { ref: own, host: holder.host }, cwd })?.handoff;
  if (!phaseVersion || !fullCommit(phaseVersion) || !plan || plan.spec.layout < NOTES_LAYOUT
    || !row || row.deployed || row.parks?.length || openQuestionOn(plan, phase) || !prior || !isDeepStrictEqual(prior, row.handoff)
    || !item || item.done || plan.phases.flatMap(p => p.tasks).filter(t => t.id === task).length !== 1) return stale;

  const gate = item.gate || isGateItem(item.text);
  const approval = gate && taskApproval(record.view, plan, phase, task);
  if (gate && (!approval || evidence !== undefined)) return stale;
  if (!gate && checkEvidence(row, item.text, evidence)) return stale;
  if (!gate && row.code && head !== target.head && !publishedJoinedCode(git, target, head)) return stale;
  const shown = approval ? approvalEvidence(approval) : row.code
    ? head + " on origin/" + target.branch + (evidence ? " · " + evidence : "") : evidence;
  if (!shown) return stale;
  const complete = row.tasks.every(t => t.done || t.id === task);
  const operation = { action: "tick", spec, phase, expected, phaseVersion, generation, task, ...(evidence && { evidence }) } as const;
  const board = { ...selection, executionPath, common, holder, operation };
  if (!await held.approve({ ...commonScope, action: "update", plan: "joined", task, item: item.text,
    evidence: shown, complete, board, recordHead, main })) return stale;

  const boardDeps = claudeBoardDependencies({ selection, caller: commonScope.caller, ports }, readers, matches, deps);
  const sent = await runPairedBoard({ cwd, revision, executionPath, expectedOwn: own, read: authority.read.bind(authority) },
    operation, async actual => isDeepStrictEqual(actual, board) && await ports.current() ? { ok: true, value: true } : stale,
    boardDeps, { head, board: recordHead, ...(row.code && !gate && { published: head }) });
  const actor = { ref: own, host: holder.host };
  if (!sent.ok || sent.value.kind !== "landed" || !isDeepStrictEqual(sent.attemptedBy, actor) || !await ports.current()) return uncertain;
  const tip = records.fetchTip();
  if (tip.kind !== "at" || tip.sha !== sent.value.sha) return uncertain;
  const after = openRecordView(records, tip);
  if (!after.ok || !editRegistration(git, cwd, target, own, holder, registration, after.value)) return uncertain;
  if (!verifiedTick(record.view, after.value, operation, { actor, evidence: shown, cwd })) return uncertain;
  return { ok: true, value: { plan: "joined", task, evidence: shown, complete } };
}

const text = (value: unknown) => typeof value === "string" && terminalWord(value) && value === value.trim();

export async function runClaudePairedProgress(input: Input, authority: ClaudeProgressAuthority,
  deps?: ClaudePairedDeps): Promise<Result<Updated>> {
  try {
    const step = structuredClone(input);
    const { cwd, request, generation, receipt, action, task, evidence } = step;
    if (action !== "update" || receipt.registration.kind !== "registered" || !fullCommit(receipt.registration.sha)
      || !text(task) || (evidence !== undefined && !text(evidence))
      || !isDeepStrictEqual(step, { cwd, request, generation, receipt, action, task, ...(evidence && { evidence }) })) return stale;
    const held = await bindClaudeStep(step, "update", authority, validClaudeProgress, deps);
    if (!held || held.before !== undefined) return stale;
    const { selection, holder, common, ports, target } = held;
    const readers = cycleReaders({ selection, holder, common, request: { target, action, executionPath: selection.claudeRoot } }, ports);
    return held.plan.kind === "files" ? await updateFiles(held, readers, step) : await updateJoined(held, readers, step, authority, deps);
  } catch { return uncertain; }
}
