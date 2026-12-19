import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../board/load";
import { createExclusive } from "../claims/atomic-file";
import { managedBoard } from "../commands/managed-board";
import { isPhaseId, normalizePhaseHint, parseContextRequest } from "../context/request";
import { fullCommit } from "../core/commit";
import { isGateItem } from "../core/gate";
import { parseJson } from "../core/json";
import { systemRunner } from "../core/run";
import { terminalWord } from "../launch/request";
import { SPEC_NAME } from "../launch/title";
import { phaseDocPath } from "../plan/kinds";
import { readWritablePlan } from "../plan/state-source";
import { openQuestionOn } from "../questions/on-phase";
import { gitRecordPort } from "../record/ref";
import { openRecordView } from "../record/view";
import { activePlanWriter } from "../runtime/claude/active-plan-writer";
import type { StageB } from "../runtime/claude/handoff-authority-question";
import type { ClaudePairedDeps } from "../runtime/claude/paired-entry";
import { observeClaudeClaim } from "../runtime/claude/paired-joined";
import { validClaudeProgress } from "../runtime/claude/paired-progress";
import { originalProof } from "../runtime/codex/entry-recovery";
import { managedReaders } from "../runtime/codex/managed";
import { entryFile, readEntry } from "../runtime/codex/managed-entry-intent";
import { trackedProgress } from "../runtime/codex/paired-board-recovery";
import { entryOperation } from "../runtime/codex/shared-handoff";
import { publishedJoinedCode } from "../runtime/codex/shared-handoff-scope";
import { editCheckout, editRefs, editRegistration } from "../runtime/managed-edit-checks";
import { answer } from "./installed-claude-file-stream";

interface Approval {
  root: string;
  turn: string;
  pin: unknown[];
  confirm: boolean;
  current(): boolean;
  granted(question: string, head: string): boolean;
}

export function progressRequest(request: string, task?: string, evidence?: string) {
  const field = (text: string, max: number) => text.isWellFormed() && text.trim() === text && terminalWord(text)
    && !text.startsWith("--") && Buffer.byteLength(text) <= max;
  if (!task || !evidence || !field(task, 1024) || !field(evidence, 4096)) return;
  const { mode, name: spec, hint: phase } = parseContextRequest([request], () => true);
  if (mode !== "update" || !spec || !SPEC_NAME.test(spec) || !phase || !isPhaseId(phase) || normalizePhaseHint(phase) !== phase
    || request !== "update " + spec + " " + phase) return;
  return { request, task, evidence, spec, phase };
}

const denied = { ok: false, reason: "Verify the original joined pickup, exact task, published evidence and SDK grant." } as const;
const hash = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
type Target = NonNullable<ReturnType<typeof progressRequest>>;

export async function joinedProgress(input: Target, ready: StageB, approval: Approval, deps: ClaudePairedDeps) {
  const { request, spec, phase, task, evidence } = input;
  const { pickup, receipt, orientation } = ready;
  const { confirmation, generation, receipt: loaded } = pickup.scope;
  const { branch, head: pickupHead, docs, defaultBranch, main } = confirmation;
  const { registration } = receipt;
  if (registration.kind !== "registered" || confirmation.plan !== "joined" || docs !== "main" || !fullCommit(pickupHead)
    || !fullCommit(main) || confirmation.spec !== spec || confirmation.phase !== phase || !approval.current()) return denied;
  const writer = await activePlanWriter(deps);
  if (!writer || writer.generation !== generation || writer.pin.branch !== "refs/heads/" + branch || writer.pin.originKey !== confirmation.originKey
    || !isDeepStrictEqual(writer.pin.codex, pickup.scope.codex)) return denied;
  const { git, caller } = writer;
  const { selectionId, ref: own, cwd } = caller;
  if (!isDeepStrictEqual({ ...loaded, selectionId }, caller)) return denied;
  const target = { spec, phase, branch, head: pickupHead, docs, defaultBranch };
  const { head } = writer.pin;
  if (head !== pickupHead && !publishedJoinedCode(git, target, head)) return denied;
  const file = entryFile(git, own, target);
  if (!file.ok) return denied;
  const marker = file.value;
  const intact = () => approval.current() && readEntry(marker + ".claude-ready") === JSON.stringify(ready)
    && readEntry(marker + ".claude") === orientation && readEntry(marker + ".handoff") === undefined
    && readEntry(marker + ".claude-note") === undefined && readEntry(marker + ".ticks") === undefined;
  if (!intact()) return denied;
  const native = await managedReaders(cwd, "claude", deps.managed);
  if (!native.ok || !isDeepStrictEqual(native.value.own, own)) return denied;
  const { holder } = native.value;
  const board = registration.sha;
  const plan = { kind: "joined", recordHead: board } as const;
  const op = entryOperation({ cwd, runtime: "claude", generation, shared: true, target, plan },
    parseJson(readEntry(marker) ?? ""), native.value);
  if (op?.action !== "confirm" || !isDeepStrictEqual(op.confirmation, confirmation)) return denied;
  const entry = originalProof(cwd, op, { own, holder, runner: systemRunner });
  if (!entry?.current() || !isDeepStrictEqual(entry.receipt, receipt)) return denied;
  const current = () => intact() && entry.current();
  const spentFile = join(approval.root, "claude-update-used-" + hash([own, approval.turn]));
  let consumed: string | undefined = undefined;
  let question: string | undefined = undefined;
  const spent = () => !!consumed && readEntry(spentFile) === consumed && !!question && current() && approval.granted(question, head);
  const { bound, scope } = writer.bind({ spent, granted: async () => spent() });
  if (!isDeepStrictEqual(holder, scope.holder)) return denied;
  const seen = await observeClaudeClaim({ selection: scope, holder, target, generation, entry }, async () => native);
  if (!seen?.ok) return denied;
  const { inputs, expected } = seen.value;
  const matches = (fresh: RuntimeBoardInputs) => {
    const { record } = fresh.plans;
    return current() && !fresh.plans.pending && fresh.base.sha === main && record.kind === "read" && record.live
      && record.view.tip.kind === "at" && record.view.tip.sha === board
      && editRegistration(git, cwd, target, own, holder, registration, record.view)
      && editRefs(git, fresh, target, head) && editCheckout(git, cwd, target, head, fresh, holder);
  };
  const { record } = inputs.plans;
  if (!matches(inputs) || record.kind !== "read") return denied;
  const joined = readWritablePlan(record.view, spec);
  const row = joined?.phases.find(p => p.id === phase);
  const item = row?.tasks.find(t => t.id === task);
  const phaseVersion = record.view.version(phaseDocPath(spec, phase));
  if (!joined || !row?.code || !row.handoff || row.deployed || row.parks?.length || openQuestionOn(joined, phase)
    || !item || item.done || item.gate || isGateItem(item.text) || !phaseVersion || !fullCommit(phaseVersion)
    || joined.phases.flatMap(p => p.tasks).filter(t => t.id === task).length !== 1) return denied;
  const operation = { action: "tick", spec, phase, expected, phaseVersion, generation, task, evidence } as const;
  const shown = head + " on origin/" + branch + " · " + evidence;
  const complete = row.tasks.every(t => t.done || t.id === task);
  const tick = { caller, selectionId, request, generation, receipt, confirmation, orientation, head, action: "update", plan: "joined",
    task, item: item.text, evidence: shown, complete, board: { ...scope, operation }, recordHead: board, main } as const;
  const check = hash([approval.pin, ready, writer.pin, operation, board, main, item.text, shown, complete]);
  question = [
    "Scripted QA update of " + spec + " phase " + phase + " on the joined board at " + board,
    "Mark " + JSON.stringify(task) + " " + JSON.stringify(item.text) + " complete?",
    "Evidence " + JSON.stringify(shown),
    "This stamps the current registration and retains the claim and note.",
    "Reply “" + answer.update + "” and obtain independent controller approval.",
    "Update check " + check,
  ].join("\n");
  if (!current() || !await writer.current()) return denied;
  if (!approval.confirm) return { ok: true, value: { kind: "proposal", question } } as const;
  const decision = { scope: tick, stageB: ready, turn: approval.turn, approved: approval.granted(question, head), unanswered: false };
  if (!validClaudeProgress(tick, decision)) return denied;
  consumed = hash([check, approval.turn, selectionId]);
  if (!createExclusive(spentFile, consumed, crypto.randomUUID()) || !spent()) return denied;
  const sent = await managedBoard(cwd, operation, {
    ...bound, seams: trackedProgress(tick.board, { head, board }),
    async read() {
      const fresh = await native.value.read();
      return fresh.ok && spent() && matches(fresh.value) ? fresh : denied;
    },
  });
  if (!sent.ok) return sent;
  const actor = { ref: own, host: holder.host };
  if (sent.value.kind !== "landed" || !isDeepStrictEqual(sent.attemptedBy, actor) || !spent()) return denied;
  const port = gitRecordPort(git);
  const tip = port?.fetchTip();
  if (!port || tip?.kind !== "at" || tip.sha !== sent.value.sha) return denied;
  const after = openRecordView(port, tip);
  if (!after.ok || !editRegistration(git, cwd, target, own, holder, registration, after.value)) return denied;
  const result = readWritablePlan(after.value, spec)?.phases.find(p => p.id === phase);
  const done = result?.tasks.find(t => t.id === task);
  if (!done?.done || done.evidence !== shown || !isDeepStrictEqual(done.doneBySession, actor)
    || !isDeepStrictEqual(result?.handoff, row.handoff)) return denied;
  return { ok: true, value: { kind: "updated", task, evidence: shown, complete } } as const;
}
