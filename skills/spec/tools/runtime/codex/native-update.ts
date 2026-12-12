import { isDeepStrictEqual } from "node:util";
import { previewClaim } from "../../claims/managed";
import { isGateItem } from "../../core/gate";
import { systemRunner } from "../../core/run";
import { terminalWord } from "../../launch/request";
import { checkEvidence } from "../../phases/tick";
import { phaseDocPath } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { approvalEvidence, approvalOf } from "../../questions/gate";
import { NOTES_LAYOUT } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { withManagedEdit } from "../managed-edit";
import { editCheckout, editRefs, editRegistration } from "../managed-edit-checks";
import { verifyWriter } from "../writer-contract";
import { inspectCandidate } from "./candidate";
import { cycleReaders } from "./cycle-readers";
import { originalProof } from "./entry-recovery";
import { fileProgress } from "./file-progress";
import { codexTurn, previousTurn } from "./installed-cycle";
import type { RestartCatalogs } from "./installed-restart";
import { installedWriterHost } from "./installed-selection";
import { managedReaders } from "./managed";
import { readEntry } from "./managed-entry-intent";
import { nativeEntry } from "./native-execute-entry";
import { bindNativeStep } from "./native-pickup";
import { boardWithCatalogs, runPairedBoard } from "./paired-board";

export interface UpdateRequest {
  action: "update" | "confirm-update";
  spec: string;
  phase: string;
  task: string;
  evidence?: string;
}
export type UpdateOutcome =
  | { kind: "update"; plan: "files" | "joined"; question: string }
  | { kind: "updated"; plan: "files" | "joined"; task: string; evidence: string; message: string };
type Response = { ok: true; value: UpdateOutcome } | { ok: false; status: "blocked" | "reconcile"; reason: string };
const stale = { ok: false, status: "blocked", reason: "Verify the original pickup, exact open task and evidence for the held phase." } as const;
const uncertain = { ok: false, status: "reconcile", reason: "Preserve the claim and verify the task and pending board changes before retrying." } as const;
const text = (value: unknown): value is string => typeof value === "string" && !!value && terminalWord(value) && value.trim() === value;

export function validUpdate(request: UpdateRequest) {
  const { action, spec, phase, task, evidence } = request;
  return (action === "update" || action === "confirm-update") && text(task) && (evidence === undefined || text(evidence))
    && isDeepStrictEqual(request, { action, spec, phase, task, ...(evidence && { evidence }) });
}

async function held(request: UpdateRequest, catalogs?: RestartCatalogs) {
  const { spec, phase, action } = request;
  const bound = await bindNativeStep(spec, phase, action === "update" ? "question" : "reply", "update", catalogs);
  if (!bound.ok) return;
  const { base, native, selection, holder, common, file, captured, installations, input, unchanged } = bound.value;
  const { cwd } = base;
  const heldEntry = nativeEntry(bound.value);
  if (!heldEntry) return;
  const { target, plan, op } = heldEntry;
  const deps = { ...native, runner: systemRunner, installations, inspectCandidate, now: () => new Date().toISOString() };
  const entry = originalProof(cwd, op, deps);
  if (!entry?.current()) return;
  const scope = { selection, holder, common, request: { ...base, target, action: "update", receipt: entry.receipt } } as const;
  const turn = previousTurn(scope, file, readEntry(file + ".installed"));
  if (!turn || turn === captured.originalTurn || turn === captured.selectionId) return;
  const current = async () => unchanged() && entry.current() && readEntry(file + ".handoff") === undefined
    && previousTurn(scope, file, readEntry(file + ".installed")) === turn && await codexTurn(selection, turn)
    && (await captured.refresh()).ok;
  const readers = cycleReaders(scope, {
    native: managedReaders, runner: systemRunner, readHost: installedWriterHost(input, bound.value.catalogs), current,
  });
  const guarded = await readers(cwd, "codex");
  if (!guarded.ok) return;
  const binding = [captured.binding, selection.claudeRoot, selection.codexRoot, common, holder, base, turn, entry.receipt];
  return { ...bound.value, binding, op, target, plan, entry, current, deps: { ...deps, read: guarded.value.read } };
}

type Held = NonNullable<Awaited<ReturnType<typeof held>>>;

function consent(state: Held, task: string, item: string, evidence: string, version: string, complete: boolean) {
  const { target: { spec, phase }, plan, captured, binding } = state;
  const key = Bun.CryptoHasher.hash("sha256", JSON.stringify([binding, task, item, evidence, version, complete]), "hex");
  const answer = plan.kind === "joined" ? "Yes, update the board" : "Yes, update locally";
  const question = [
    "Mark " + spec + " phase " + phase + " task " + JSON.stringify(task) + " complete?",
    JSON.stringify(item), "Evidence " + JSON.stringify(evidence),
    plan.kind === "joined" ? "This updates the shared board and session stamp. It sends no code."
      : "This changes only the local phase file" + (complete ? " and its completion checkbox in progress.md." : "."),
    "Reply “" + answer + "” to approve this update. The claim and handoff note stay in place.",
    "Update check " + key,
  ].join("\n");
  return { key, question, approved: captured.matchesQuestion(question) && captured.matchesAnswer(answer) };
}

async function fileUpdate(state: Held, request: UpdateRequest): Promise<Response> {
  const { base, target, git, file, entry, deps, captured, op } = state;
  const progress = fileProgress(git, base.cwd, target, file, entry.receipt);
  if (!progress || !request.evidence) return stale;
  const { task, evidence } = request;
  let response: Response = stale;
  let attempted = false;
  const checked = await withManagedEdit(base.cwd, op, progress.authorize(entry.proof), deps,
    () => entry.current() && progress.valid(), context => {
      const head = git.out(["rev-parse", "--verify", "HEAD"]);
      if (context.joined || context.phase !== target.phase || !head.ok || head.value !== base.target.head) return stale;
      const tick = progress.plan(task, evidence);
      if (!tick) return stale;
      const { question, key, approved } = consent(state, task, tick.item, evidence, tick.version, tick.complete);
      if (request.action === "update") {
        response = { ok: true, value: { kind: "update", plan: "files", question } };
        return { ok: true, value: true };
      }
      if (!approved) return stale;
      attempted = true;
      const applied = tick.apply(captured.selectionId, key);
      if (applied.ok) response = { ok: true, value: { kind: "updated", plan: "files", task, evidence,
        message: "Local progress saved. Commit just the task changes before the separate handoff note." } };
      return applied;
    });
  return checked.ok ? response : attempted ? uncertain : stale;
}

async function joinedUpdate(state: Held, request: UpdateRequest): Promise<Response> {
  const { deps, base, holder, selection, common, git, entry, target, current } = state;
  const { cwd, generation, target: { head }, executionPath } = base;
  const { own } = selection;
  const { spec, phase, task, evidence } = request;
  if (state.plan.kind !== "joined" || entry.receipt.registration.kind !== "registered") return stale;
  const fresh = await deps.read();
  if (!fresh.ok || fresh.value.plans.pending) return stale;
  const { record } = fresh.value.plans;
  if (record.kind !== "read" || !record.live || record.view.tip.kind !== "at") return stale;
  const { view } = record;
  const board = record.view.tip.sha;
  const version = view.version(phaseDocPath(spec, phase));
  const plan = readWritablePlan(view, spec);
  const row = plan?.phases.find(p => p.id === phase);
  const item = row?.tasks.find(t => t.id === task);
  const records = gitRecordPort(git);
  const initial = records && openRecordView(records, { kind: "at", sha: state.plan.recordHead });
  const before = initial?.ok && readWritablePlan(initial.value, spec)?.phases.find(p => p.id === phase)?.handoff;
  if (!version || !plan || plan.spec.layout < NOTES_LAYOUT || !row || !item || item.done
    || plan.phases.flatMap(p => p.tasks).filter(t => t.id === task).length !== 1
    || !before || !isDeepStrictEqual(before, row.handoff) || !editRefs(git, fresh.value, target, head)
    || !editCheckout(git, cwd, target, head, fresh.value, holder)
    || !editRegistration(git, cwd, target, own, holder, entry.receipt.registration, view)) return stale;
  const gate = item.gate || isGateItem(item.text);
  const approval = gate && approvalOf(plan, phase, task);
  if (gate && (!approval || evidence !== undefined)) return stale;
  if (!gate && checkEvidence(row, item.text, evidence)) return stale;
  if (!gate && row.code && head !== target.head) return stale;
  const shown = approval ? approvalEvidence(approval) : row.code
    ? head + " on origin/" + target.branch + (evidence ? " · " + evidence : "") : evidence;
  if (!shown) return stale;
  const held = await withWorkspaceLease(cwd, systemRunner, async verifyLease => {
    if (!await current()) return stale;
    return previewClaim(cwd, { action: "release", spec, phase }, { ...deps,
      verifyLease: () => verifyWriter({ ...deps, projectDir: cwd, verifyLease }, generation) });
  });
  if (!held.ok || !entry.proof.matchesClaim(held.value)) return stale;
  const operation = { action: "tick", spec, phase, expected: held.value, phaseVersion: version, generation, task,
    ...(evidence && { evidence }) } as const;
  const { question, approved } = consent(state, task, item.text, shown, board, row.tasks.every(t => t.done || t.id === task));
  if (request.action === "update") return { ok: true, value: { kind: "update", plan: "joined", question } };
  if (!approved) return stale;
  const expected = { ...selection, common, holder, executionPath, operation };
  const sent = await runPairedBoard(state.input, operation, async scope =>
    isDeepStrictEqual(scope, expected) && await current() ? { ok: true, value: true } : stale,
  state.catalogs && boardWithCatalogs(state.catalogs), { head, board });
  const actor = { ref: own, host: holder.host };
  if (!sent.ok || sent.value.kind !== "landed" || !isDeepStrictEqual(sent.attemptedBy, actor) || !records) return uncertain;
  const tip = records.fetchTip();
  if (tip.kind !== "at" || tip.sha !== sent.value.sha) return uncertain;
  const after = openRecordView(records, tip);
  if (!after.ok || !editRegistration(git, cwd, target, own, holder, entry.receipt.registration, after.value)) return uncertain;
  const updated = readWritablePlan(after.value, spec)?.phases.find(p => p.id === phase);
  const done = updated?.tasks.find(t => t.id === task);
  if (!done?.done || done.evidence !== shown || !isDeepStrictEqual(done.doneBySession, actor)
    || !isDeepStrictEqual(updated?.handoff, before)) return uncertain;
  return { ok: true, value: { kind: "updated", plan: "joined", task, evidence: shown, message: "Verified the task on the shared board." } };
}

export async function runNativeUpdate(input: UpdateRequest, catalogs?: RestartCatalogs): Promise<Response> {
  try {
    const request = structuredClone(input);
    if (!validUpdate(request)) return stale;
    const state = await held(request, catalogs);
    if (!state) return stale;
    return state.plan.kind === "files" ? await fileUpdate(state, request) : await joinedUpdate(state, request);
  } catch { return uncertain; }
}
