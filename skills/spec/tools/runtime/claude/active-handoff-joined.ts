import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import { managedBoard, type ManagedBoardDeps } from "../../commands/managed-board";
import { withNativePublication } from "../../commands/managed-handoff";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { phaseDocPath } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { cleanHandoff } from "../../publish/managed-handoff";
import { pendingSpecDocs } from "../../publish/snapshot";
import { joinedHandoffNote } from "../../plan/joined-handoff-note";
import { listOutbox, outboxDir } from "../../record/outbox";
import { gitRecordPort } from "../../record/ref";
import { openRecordView, type RecordView } from "../../record/view";
import { readEntry } from "../codex/managed-entry-intent";
import { pendingProgress, recoverProgress, trackedProgress } from "../codex/paired-board-recovery";
import { claudeFileRetry, recordClaudeRejection, type ClaudeAttempt } from "../codex/pre-send-recovery";
import { runSharedHandoff } from "../codex/shared-handoff";
import { joinedHistory, originalJoinedPhase } from "../codex/shared-handoff-scope";
import { editCheckout, editRefs, editRegistration } from "../managed-edit-checks";
import { activeHandoffReaders } from "./active-handoff-readers";
import type { ClaudePairedDeps } from "./paired-entry";
import type { ActiveHandoffAuthority } from "./paired-handoff";
import { claudeBoardDependencies, observeClaudeClaim, type JoinedApproval } from "./paired-joined";
import type { bindClaudeStep } from "./paired-progress-entry";

type Scope = Parameters<ActiveHandoffAuthority["authorize"]>[0];
type Held = NonNullable<Awaited<ReturnType<typeof bindClaudeStep<Scope>>>>;
const stale = { ok: false, reason: "Verify the current joined phase, registration and approved Claude note." } as const;
const uncertain = { ok: false, reason: "Keep the claim and reconcile the joined note before continuing. Do not resend." } as const;

type Publication = Extract<Scope, JoinedApproval>;

function joinedAttempt(scope: Publication, turn: string): ClaudeAttempt {
  const { selectionId, caller: { selectionId: active, ...caller }, board: { selectionId: selected, ...board }, ...stable } = scope;
  return { turn, digest: Bun.CryptoHasher.hash("sha256", JSON.stringify([caller, stable, board, turn]), "hex") };
}

async function retryFeature(held: Held, scope: Publication, view: RecordView) {
  const { git, file, common, target, head, editDeps, baseRequest, roots, ports } = held;
  const { note, receipt, generation, history, board: { operation } } = scope;
  const { spec, phase, docs, defaultBranch } = target;
  if (!history.commits.length || listOutbox(outboxDir(common)).length || scope.action !== "publish") return stale;
  const handoff = readWritablePlan(view, spec)?.phases.find(p => p.id === phase)?.handoff;
  const original = handoff && originalJoinedPhase(git, roots.cwd, target, editDeps, receipt.registration,
    history.board, view, handoff, note);
  const marker = file + ".handoff";
  const previous = parseJson(readEntry(marker) ?? "");
  if (!original || original.phaseVersion !== operation.phaseVersion || !isRecord(previous)
    || !isRecord(previous.claude) || typeof previous.claude.turn !== "string") return stale;
  const base = original.parent;
  const claude = joinedAttempt({ ...scope, history: { ...history, board: base } }, previous.claude.turn);
  const plan = { kind: "joined", recordHead: history.board } as const;
  const text = JSON.stringify({ schema: 1, binding: receipt.binding, nonce: receipt.nonce, head, plan, claude });
  const request = { spec, phase, head, defaultBranch, docs, plan, note, expected: operation.expected };
  const retry = claudeFileRetry(git, common, marker, text, request, history, target.head, { generation, attempt: claude });
  if (!retry) return stale;
  const decision = await held.approve({ ...scope, featureRetry: { ...claude, base, fingerprint: retry.fingerprint } });
  if (!decision) return stale;
  return runSharedHandoff({ ...baseRequest, ...roots, head, receipt, action: "handoff", note, plan },
    undefined, activeHandoffReaders(held, true), history, retry.permit(decision.turn, ports.current), claude);
}

// The streamed board entry requires an init receipt. Bind the same managed write
// and recovery operations directly to the active writer and its approved scope.
export async function sendActiveJoined(held: Held, action: JoinedApproval["action"], note: string, deps?: ClaudePairedDeps,
  protection?: "record" | "retry-feature") {
  const { selection, holder, common, target, head, proof, ports, git, commonScope, editDeps, baseRequest, roots } = held;
  const { receipt, generation, caller } = commonScope;
  const { own, cwd, claudeRoot: executionPath } = selection;
  const { spec, phase, docs, defaultBranch, branch } = target;
  if (docs !== "main" || receipt.registration.kind !== "registered" || !fullCommit(receipt.registration.sha)) return stale;
  const readers = activeHandoffReaders(held, false);
  const observed = await observeClaudeClaim({ selection, holder, target, generation, entry: proof }, readers);
  if (!observed?.ok) return stale;
  const { inputs, expected } = observed.value;
  const { record } = inputs.plans;
  if (!expected.originKey || record.kind !== "read" || !record.live || record.view.tip.kind !== "at") return stale;
  const board = record.view.tip.sha;
  const main = inputs.base.sha;
  const work = joinedHistory(git, target, head, record.view, editDeps, receipt.registration);
  const actor = { ref: own, host: holder.host };
  const path = phaseDocPath(spec, phase);
  const registered = (view: RecordView) => {
    if (!editRegistration(git, cwd, target, own, holder, receipt.registration, view)) return;
    return joinedHandoffNote(view, spec, phase);
  };
  const parent = (tip: string) => {
    const result = git.out(["--no-replace-objects", "show", "-s", "--format=%P", tip]);
    return result.ok && fullCommit(result.value) ? result.value : undefined;
  };
  const prior = registered(record.view);
  if (!prior || !work || !fullCommit(board) || !fullCommit(main)) return stale;
  const retry = protection === "retry-feature";
  if (retry && work.published) return stale;
  const from = action === "reconcile" || retry ? parent(board) : board;
  if (!from) return stale;
  const version = git.out(["--no-replace-objects", "rev-parse", from + ":" + path]);
  if (!version.ok || !fullCommit(version.value)) return stale;
  const operation = { action: "note", spec, phase, expected, phaseVersion: version.value, generation, note } as const;
  const scope = { ...selection, executionPath, common, holder, operation };
  const pending = action === "reconcile" ? pendingProgress(scope, "reconcile") : undefined;
  if (action === "reconcile") {
    if (!pending || pending.scope.base !== from || pending.scope.attempt.commit !== board || pending.scope.head !== head
      || prior.note !== note || !isDeepStrictEqual(prior.actor, actor)) return stale;
  } else if (inputs.plans.pending || (!retry && (prior.note === note || record.view.version(path) !== version.value))) return stale;
  const history = { board, main, ...work };
  const destination = { originKey: expected.originKey, branch, docs: defaultBranch, release: true, endRegistration: true } as const;
  const matches = (fresh: RuntimeBoardInputs) => {
    const { record } = fresh.plans;
    const changes = pendingSpecDocs(git, main);
    const plan = { kind: "joined", recordHead: board } as const;
    return record.kind === "read" && record.live && record.view.tip.kind === "at" && record.view.tip.sha === board
      && fresh.base.sha === main && (readEntry(held.file + ".handoff") !== undefined) === retry && held.unchanged()
      && changes.ok && !changes.value.deleted.length && !changes.value.publish.length
      && cleanHandoff(git, { spec, phase, docs, defaultBranch, head, plan, note, expected }).ok
      && editRefs(git, fresh, target, work.published ?? target.head) && editCheckout(git, cwd, target, head, fresh, holder);
  };
  if (!matches(inputs)) return stale;
  const proposal = { ...commonScope, action, path, note, history, destination, board: { ...scope, ...(pending && { recovery: pending.scope }) } };
  if (retry) return retryFeature(held, proposal, record.view);
  const decision = await held.approve(proposal);
  if (!decision) return stale;
  const guarded = claudeBoardDependencies({ caller, selection, ports }, readers, matches, deps);
  const native = await guarded.readers(cwd, "claude");
  if (!native.ok) return stale;
  const bound: ManagedBoardDeps = {
    ...editDeps, ...native.value, env: guarded.env, readClaudeInitiator: guarded.readClaudeInitiator, now: () => new Date(),
    async read() {
      const fresh = await native.value.read();
      return fresh.ok && isDeepStrictEqual(fresh.value.claudeProcesses, editDeps.initialClaudeProcesses) ? fresh : stale;
    },
  };
  const pin = { head, board, published: history.published };
  const sent = pending ? await recoverProgress(scope, bound, pending, pin)
    : await managedBoard(cwd, operation, { ...bound, seams: trackedProgress(scope, pin) });
  if (!sent.ok || !isDeepStrictEqual(sent.attemptedBy, actor) || !await ports.current()) return uncertain;
  const tip = pending && sent.value.kind === "unchanged" ? board
    : !pending && sent.value.kind === "landed" ? sent.value.sha : undefined;
  const port = gitRecordPort(git);
  const latest = port?.fetchTip();
  if (!tip || !fullCommit(tip) || !port || latest?.kind !== "at" || latest.sha !== tip || parent(tip) !== from) return uncertain;
  const view = openRecordView(port, latest);
  const landed = view.ok && registered(view.value);
  if (!landed || landed.note !== note || !isDeepStrictEqual(landed.actor, actor)) return uncertain;
  const attempt = protection === "record" && action === "publish" && work.commits.length && !work.published
    ? joinedAttempt(proposal, decision.turn) : undefined;
  const send = () => runSharedHandoff({ ...baseRequest, ...roots, head, receipt, action: "handoff", note,
    plan: { kind: "joined", recordHead: tip } }, undefined, activeHandoffReaders(held, true), { ...history, board: tip }, undefined, attempt);
  const result = attempt ? await withNativePublication(attempt.digest, send, recordClaudeRejection(common, held.file, attempt)) : await send();
  return { ...result, recordHead: tip };
}
