import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive } from "../../claims/atomic-file";
import { previewClaim } from "../../claims/managed";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { isGateItem } from "../../core/gate";
import { gitAt, gitCommonDir } from "../../core/git";
import { allTasksDone, countTasks } from "../../core/phase-entry";
import { systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { terminalWord } from "../../launch/request";
import { checkEvidence } from "../../phases/tick";
import { phaseDocPath, questionsFolder } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { openQuestionOn } from "../../questions/on-phase";
import { NOTES_LAYOUT, RECORD_LAYOUT } from "../../record/layout";
import { listOutbox, outboxDir } from "../../record/outbox";
import { gitRecordPort } from "../../record/ref";
import { reconcileAttempt } from "../../record/replay";
import { openRecordView, recordLayout } from "../../record/view";
import { sameActor, type SessionActor } from "../../sessions/session-doc";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { editCheckout, editRefs, editRegistration } from "../managed-edit-checks";
import { resolveIdentity } from "../resolve-identity";
import { pickupPhase, verifiedTick } from "../task-progress";
import { verifyWriter } from "../writer-contract";
import type { RestartCatalogs } from "./installed-restart";
import { readEntry } from "./managed-entry-intent";
import { progressBinding } from "./native-update";
import type { PhaseBinding } from "./phase-binding";
import { recoverPairedBoard } from "./paired-board";
import { pendingProgress } from "./paired-board-recovery";
import { heldPhaseNote } from "./phase-note";
import { publishedJoinedCode } from "./shared-handoff-scope";

export type TickTarget = { spec: string; phase: string; task: string };
const digest = (data: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(data), "hex");
const blocked = { ok: false, status: "reconcile", reason: "Keep the claim and original receipt. Verify the checkout, published plan and task before a fresh recovery request." } as const;

function queued(common: string, actor: SessionActor, target: TickTarget) {
  const dir = outboxDir(common);
  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return;
  const files = readdirSync(dir, { withFileTypes: true });
  if (files.length !== 1 || !files[0]?.isFile() || lstatSync(join(dir, files[0].name)).nlink !== 1) return;
  const [entry] = listOutbox(dir, [actor.ref.source]);
  if (!entry || entry.blocked || entry.refused !== undefined || !entry.actor || !sameActor(entry.actor, actor)
    || !entry.attempt || entry.command !== "paired-progress" || !isRecord(entry.args)) return;
  const { head, base, operation } = entry.args;
  if (typeof head !== "string" || !fullCommit(head) || typeof base !== "string" || !fullCommit(base)
    || !isRecord(operation) || operation.action !== "tick"
    || operation.spec !== target.spec || operation.phase !== target.phase || operation.task !== target.task) return;
  const { evidence } = operation;
  if (evidence !== undefined && (typeof evidence !== "string" || !terminalWord(evidence))) return;
  return { entry, head, base, evidence, attempt: entry.attempt };
}

export function pendingTaskMessage(target: TickTarget & { evidence?: string }, observation?: PhaseBinding) {
  try {
    const own = resolveIdentity({ env: observation ? observation.env : process.env, sources: [LOCAL_CODEX] });
    if (!own.ok) return;
    const git = observation ? gitAt(observation.cwd(), observation.runner) : gitAt(realpathSync(process.cwd()), { run(argv, options) {
      return systemRunner.run(argv, { ...options, env: { ...options?.env, GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "" } });
    } });
    const common = gitCommonDir(git);
    const port = gitRecordPort(git);
    if (!common.ok || !port) return;
    const pending = queued(common.value, { ref: own.value, host: observation ? observation.native.holder.host : hostname() }, target);
    if (!pending || pending.evidence !== target.evidence) return;
    const { entry, attempt } = pending;
    const proof = reconcileAttempt(port, { kind: "at", sha: attempt.commit }, entry, attempt);
    if (!proof || !("unchanged" in proof)) return;
    const { spec, phase, task } = target;
    const next = ["phase", "tick", spec, phase, task, "--recover"];
    const reason = "Task " + JSON.stringify(task) + " has local receipt #" + entry.n + ". Publication is unconfirmed."
      + " Keep the claim. Reconnect and check " + next.join(" ") + ". Do not resend directly.";
    return { ok: false, status: "pending-task", n: entry.n, spec, phase, task, reason, next } as const;
  } catch { return; }
}

type Source = NonNullable<Awaited<ReturnType<typeof progressBinding>>>;

async function inspectAttempt(target: TickTarget, source: Source) {
  const { base, native, holder, selection, common, git, entry: original } = source;
  const { cwd, target: { head } } = base;
  const { own } = selection;
  const actor = { ref: own, host: holder.host };
  const pending = queued(common, actor, target);
  if (source.plan.kind !== "joined" || source.target.docs !== "main" || !pending || pending.head !== head
    || original.receipt.registration.kind !== "registered") return;
  const { receipt } = original;
  const observed = await native.read();
  if (!observed.ok) return;
  const inputs = observed.value;
  const { record } = inputs.plans;
  if (record.kind !== "read" || !record.live || record.view.tip.kind !== "at" || inputs.plans.pending !== 1
    || !editRefs(git, inputs, source.target, head) || !editCheckout(git, cwd, source.target, head, inputs, holder)) return;
  const board = record.view.tip.sha;
  const mode: "reconcile" | "retry" | undefined = board === pending.attempt.commit ? "reconcile" : board === pending.base ? "retry" : undefined;
  const port = gitRecordPort(git);
  if (!port || !mode) return;
  const previous = reconcileAttempt(port, record.view.tip, pending.entry, pending.attempt);
  if (mode === "reconcile" ? !previous || !("unchanged" in previous) : !!previous) return;
  const parent = git.out(["--no-replace-objects", "show", "-s", "--format=%P", pending.attempt.commit]);
  if (!parent.ok || parent.value !== pending.base) return;
  const read = (sha: string) => openRecordView(port, { kind: "at", sha });
  const initial = read(source.plan.recordHead);
  const prior = read(pending.base);
  const intended = read(pending.attempt.commit);
  if (!initial.ok || !prior.ok || !intended.ok || recordLayout(prior.value) !== RECORD_LAYOUT
    || !editRegistration(git, cwd, source.target, own, holder, receipt.registration, prior.value)
    || !editRegistration(git, cwd, source.target, own, holder, receipt.registration, intended.value)) return;
  return { observed, inputs, board, mode, port, initial: initial.value, prior: prior.value, pending, actor, read };
}

type Attempt = NonNullable<Awaited<ReturnType<typeof inspectAttempt>>>;

function verifyAttempt(target: TickTarget, source: Source, attempt: Attempt) {
  const { spec, phase, task } = target;
  const { git, holder, selection: { own }, base: { cwd, target: { head } }, entry: { receipt } } = source;
  const { prior, pending, initial, actor, read } = attempt;
  const plan = readWritablePlan(prior, spec);
  const row = plan?.phases.find(p => p.id === phase);
  const item = row?.tasks.find(t => t.id === task);
  const phaseVersion = prior.version(phaseDocPath(spec, phase));
  const pickup = readWritablePlan(initial, spec);
  const note = plan && row && pickupPhase(pickup, plan, row, { actor, cwd })?.handoff;
  if (!plan || plan.spec.layout < NOTES_LAYOUT || !row || !item || item.done || !note || !phaseVersion
    || row.deployed || row.parks?.length || item.gate || isGateItem(item.text) || openQuestionOn(plan, phase)
    || prior.paths().filter(path => path.startsWith(questionsFolder(spec))).length !== (plan.questions?.length ?? 0)
    || plan.phases.flatMap(p => p.tasks).filter(t => t.id === task).length !== 1
    || checkEvidence(row, item.text, pending.evidence)) return;
  const publicationCurrent = () => !row.code || source.target.head === head || publishedJoinedCode(git, source.target, head);
  if (!publicationCurrent()) return;
  const evidence = row.code ? head + " on origin/" + source.target.branch + (pending.evidence ? " · " + pending.evidence : "") : pending.evidence;
  if (!evidence) return;
  const matches = (sha: string) => {
    const view = read(sha);
    if (!view.ok || !editRegistration(git, cwd, source.target, own, holder, receipt.registration, view.value)) return;
    return verifiedTick(prior, view.value, target, { actor, evidence, cwd });
  };
  if (matches(pending.attempt.commit)) return { note, item, phaseVersion, publicationCurrent, evidence, matches };
}

async function proposal(target: TickTarget, source: Source) {
  const attempt = await inspectAttempt(target, source);
  if (!attempt) return;
  const verified = verifyAttempt(target, source, attempt);
  if (!verified) return;
  const { note, item, phaseVersion, publicationCurrent, evidence, matches } = verified;
  const { observed, inputs, board, mode, port, prior, pending, actor } = attempt;
  const { spec, phase, task } = target;
  const { base, holder, common, git, captured, selection, entry: original, current: active, deps, runner, turn } = source;
  const { cwd, generation, executionPath, target: { head } } = base;
  const { own } = selection;
  const { receipt } = original;
  const claim = await withWorkspaceLease(cwd, runner, async verifyLease => {
    if (!await active()) return blocked;
    return previewClaim(cwd, { spec, phase, action: "release" }, { ...deps, read: async () => observed,
      verifyLease: () => verifyWriter({ ...deps, projectDir: cwd, verifyLease }, generation) });
  });
  if (!claim.ok || !original.proof.matchesClaim(claim.value)) return;
  const operation = { action: "tick", spec, phase, expected: claim.value, phaseVersion, generation, task,
    ...(pending.evidence && { evidence: pending.evidence }) } as const;
  const scope = { ...selection, common, holder, executionPath, operation };
  const recordPin = pendingProgress(scope, mode);
  if (!recordPin || !isDeepStrictEqual(pending.entry, recordPin.entry)) return;
  const noteScope = { git, common, cwd, target: source.target, own, holder, generation, entry: original, expected: claim.value, head };
  const fresh = async () => await active() && isDeepStrictEqual(pending, queued(common, actor, target))
    && isDeepStrictEqual(recordPin, pendingProgress(scope, mode))
    && heldPhaseNote(noteScope, prior, note, recordPin)
    && editRefs(git, inputs, source.target, head) && publicationCurrent();
  const expected = { ...scope, recovery: recordPin.scope };
  const key = digest([captured.binding, receipt, turn, { ...expected, selectionId: captured.originalTurn }, board, inputs.base.sha, recordPin.text]);
  const marker = join(common, "spec-driven-tick-recovery-" + digest([own, captured.originalTurn]) + ".json");
  const question = [
    "The original board is unchanged. Retry only this task update once?",
    spec + " phase " + phase + " task " + JSON.stringify(task) + " " + JSON.stringify(item.text) + ".",
    "Evidence " + JSON.stringify(evidence) + ".",
    "Local receipt #" + pending.entry.n + " by " + JSON.stringify(holder.user) + " in " + JSON.stringify(cwd) + ".",
    "Keep the claim, registration and handoff note in place. Board " + board,
  ].join("\n\n");
  return { active, fresh, publicationCurrent, scope: expected, operation, mode, port, board, head, actor, evidence, matches,
    marker, question, pin: digest([key, question]), captured, input: source.input } as const;
}

export async function recoverTick(target: TickTarget, reply: boolean, readers?: RestartCatalogs, observation?: PhaseBinding) {
  try {
    const source = await progressBinding(target, { observation, catalogs: readers, ...(reply && { stage: "reply" }) });
    if (!source) return blocked;
    const draft = await proposal(target, source);
    if (!draft || !await draft.fresh()) return blocked;
    const { marker, pin, captured, question } = draft;
    const retry = draft.mode === "retry";
    if ((!retry && reply) || (retry && source.worker)) return blocked;
    if (retry && !reply) return createExclusive(marker, pin, crypto.randomUUID())
      ? { ok: true, value: { kind: "question", finalAnswer: question } } as const : blocked;
    if (retry) {
      const answer = await captured.readReply?.();
      if (readEntry(marker) !== pin || !captured.matchesQuestion(question) || !answer || !captured.matchesAnswer(answer)
        || !/^(?:yes|go ahead|(?:yes,? |please )?retry(?: (?:it|this task update))?)[.!]?$/i.test(answer)) return blocked;
    }
    const result = await recoverPairedBoard(draft.input, draft.operation, draft.mode, async scope =>
      isDeepStrictEqual(scope, draft.scope) && await draft.fresh()
        && (!retry || changeIfUnchanged(marker, pin, digest([pin, captured.selectionId]))) ? { ok: true, value: true } : blocked,
    { ...source.dispatch, async verifyRecovery(sha) {
      const tip = draft.port.fetchTip();
      return tip.kind === "at" && tip.sha === sha && !!draft.matches(sha) && await draft.active() && draft.publicationCurrent();
    } }, { head: draft.head, board: draft.board });
    if (!result.ok || !isDeepStrictEqual(result.attemptedBy, draft.actor)) return blocked;
    const board = draft.mode === "retry" && result.value.kind === "landed" ? result.value.sha
      : draft.mode === "reconcile" && result.value.kind === "unchanged" ? draft.board : undefined;
    const tip = draft.port.fetchTip();
    const row = board && tip.kind === "at" && tip.sha === board && draft.matches(board);
    if (!row || !await draft.active() || !draft.publicationCurrent()) return blocked;
    const counts = countTasks(row.tasks);
    return { ok: true, value: { kind: "recovered", ...target, mode: draft.mode, board, evidence: draft.evidence,
      complete: allTasksDone(counts), checked: counts.checked, total: row.tasks.length,
      message: (draft.mode === "retry" ? "Verified the retried task on the board." : "Verified the published task. Nothing was resent.")
        + " " + counts.checked + " of " + row.tasks.length + " tasks complete. The claim and handoff note remain in place." } } as const;
  } catch { return blocked; }
}
