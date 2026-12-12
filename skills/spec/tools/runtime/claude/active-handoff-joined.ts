import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import { managedBoard, type ManagedBoardDeps } from "../../commands/managed-board";
import { fullCommit } from "../../core/commit";
import { phaseDocPath } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { cleanHandoff } from "../../publish/managed-handoff";
import { pendingSpecDocs } from "../../publish/snapshot";
import { questionsOn } from "../../questions/on-phase";
import { NOTES_LAYOUT } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { openRecordView, type RecordView } from "../../record/view";
import { readEntry } from "../codex/managed-entry-intent";
import { pendingProgress, recoverProgress, trackedProgress } from "../codex/paired-board-recovery";
import { runSharedHandoff } from "../codex/shared-handoff";
import { fileCommits } from "../codex/shared-handoff-scope";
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

// The streamed board entry requires an init receipt. Bind the same managed write
// and recovery operations directly to the active writer and its approved scope.
export async function sendActiveJoined(held: Held, action: JoinedApproval["action"], note: string, deps?: ClaudePairedDeps) {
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
  const commits = fileCommits(git, target.head, head);
  const actor = { ref: own, host: holder.host };
  const path = phaseDocPath(spec, phase);
  const registered = (view: RecordView) => {
    if (!editRegistration(git, cwd, target, own, holder, receipt.registration, view)) return;
    const plan = readWritablePlan(view, spec);
    const row = plan?.phases.find(item => item.id === phase);
    if (plan && plan.spec.layout >= NOTES_LAYOUT && row && !row.parks?.length && !questionsOn(plan, phase).length) return row.handoff;
  };
  const parent = (tip: string) => {
    const result = git.out(["--no-replace-objects", "show", "-s", "--format=%P", tip]);
    return result.ok && fullCommit(result.value) ? result.value : undefined;
  };
  const prior = registered(record.view);
  if (!prior || !commits || !fullCommit(board) || !fullCommit(main)) return stale;
  const from = action === "reconcile" ? parent(board) : board;
  if (!from) return stale;
  const version = git.out(["--no-replace-objects", "rev-parse", from + ":" + path]);
  if (!version.ok || !fullCommit(version.value)) return stale;
  const operation = { action: "note", spec, phase, expected, phaseVersion: version.value, generation, note } as const;
  const scope = { ...selection, executionPath, common, holder, operation };
  const pending = action === "reconcile" ? pendingProgress(scope, "reconcile") : undefined;
  if (action === "reconcile") {
    if (!pending || pending.scope.base !== from || pending.scope.attempt.commit !== board || pending.scope.head !== head
      || prior.note !== note || !isDeepStrictEqual(prior.actor, actor)) return stale;
  } else if (inputs.plans.pending || prior.note === note || record.view.version(path) !== version.value) return stale;
  const history = { board, main, commits };
  const destination = { originKey: expected.originKey, branch, docs: defaultBranch, release: true, endRegistration: true } as const;
  const matches = (fresh: RuntimeBoardInputs) => {
    const { record } = fresh.plans;
    const changes = pendingSpecDocs(git, main);
    const plan = { kind: "joined", recordHead: board } as const;
    return record.kind === "read" && record.live && record.view.tip.kind === "at" && record.view.tip.sha === board
      && fresh.base.sha === main && readEntry(held.file + ".handoff") === undefined && held.unchanged()
      && changes.ok && !changes.value.deleted.length && !changes.value.publish.length
      && cleanHandoff(git, { spec, phase, docs, defaultBranch, head, plan, note, expected }).ok
      && editRefs(git, fresh, target, target.head) && editCheckout(git, cwd, target, head, fresh, holder);
  };
  if (!matches(inputs) || !await held.approve({ ...commonScope, action, path, note, history, destination,
    board: { ...scope, ...(pending && { recovery: pending.scope }) } })) return stale;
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
  const pin = { head, board };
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
  const result = await runSharedHandoff({ ...baseRequest, ...roots, head, receipt, action: "handoff", note,
    plan: { kind: "joined", recordHead: tip } }, undefined, activeHandoffReaders(held, true), { ...history, board: tip });
  return { ...result, recordHead: tip };
}
