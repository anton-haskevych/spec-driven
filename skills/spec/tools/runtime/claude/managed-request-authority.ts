import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import type { ClaudeEntryReceipt } from "./active-capture";
import { claudeHandoffAuthority, claudeHandoffPreview } from "./handoff-authority";
import type { StageB } from "./handoff-authority-question";
import type { ClaudePickupAuthority } from "./paired-confirm";
import { validActiveHandoff, type ActiveHandoffAuthority } from "./paired-handoff";
import type { ClaudeDecision, Confirmed } from "./paired-progress-entry";
import { claudePickupAuthority } from "./pickup-authority";

type Scope = Parameters<ActiveHandoffAuthority["authorize"]>[0];

// Scripted CLI input can carry the same native labels as a human reply.
export interface ClaudeApprovals {
  pickup(evidence: Confirmed, signal: AbortSignal): Promise<Result<true>>;
  firstStart?(evidence: Confirmed, signal: AbortSignal): Promise<Result<true>>;
  handoff(scope: Scope, ready: StageB, signal: AbortSignal): Promise<Result<ClaudeDecision<Scope>>>;
}

const denied = { ok: false, reason: "Separate native reply and independent approval required." } as const;

export function managedPickup(home: string, caller: ClaudeEntryReceipt, approvals?: ClaudeApprovals) {
  const native = claudePickupAuthority(home);
  let confirmed: Confirmed | undefined;
  const authority: ClaudePickupAuthority = {
    async read(scope, signal) {
      if (!isDeepStrictEqual(scope.receipt, { ...caller, selectionId: scope.receipt.selectionId })) return denied;
      const result = await native.read(scope, signal);
      if (!result.ok || result.value.kind === "orientation") return result;
      const evidence = structuredClone(result.value);
      const approval = scope.firstStart ? await approvals?.firstStart?.(evidence, signal) : await approvals?.pickup(evidence, signal);
      if (!approval?.ok || approval.value !== true || !isDeepStrictEqual(evidence, result.value)
        || signal.aborted || !isDeepStrictEqual(await native.read(scope, signal), result)) return denied;
      confirmed = result.value;
      return result;
    },
  };
  return { authority, stageA: native.stageA, confirmed: () => confirmed };
}

function withSelection(scope: Scope, selectionId: string): Scope {
  return "board" in scope ? { ...scope, selectionId, board: { ...scope.board, selectionId } } : { ...scope, selectionId };
}

// Captures rotate between turns, so only the question digest uses the confirmed pickup selection.
function questionScope(scope: Scope, ready: StageB): Scope | undefined {
  const selectionId = ready.pickup.scope.receipt.selectionId;
  if (!selectionId || !scope.selectionId || scope.selectionId !== scope.caller.selectionId || selectionId === scope.selectionId
    || ("board" in scope && scope.board.selectionId !== scope.selectionId)) return;
  return withSelection(scope, selectionId);
}

const noInit = async () => denied;

export function managedPreview(home: string, ready: StageB) {
  const preview = claudeHandoffPreview(noInit, ready, home);
  const authority: ActiveHandoffAuthority = {
    async authorize(scope, signal) {
      const proposal = questionScope(scope, ready);
      return proposal ? preview.authorize(proposal, signal) : denied;
    },
  };
  return { authority, question: preview.question };
}

export function managedHandoff(home: string, ready: StageB, approvals: ClaudeApprovals): ActiveHandoffAuthority {
  const native = claudeHandoffAuthority({
    read: noInit,
    async authorize(proposal, signal) {
      const active = withSelection(proposal, proposal.caller.selectionId);
      const result = await approvals.handoff(structuredClone(active), structuredClone(ready), signal);
      if (!result.ok || !validActiveHandoff(active, result.value) || !isDeepStrictEqual(result.value.stageB, ready)) return denied;
      return { ok: true, value: { ...result.value, scope: proposal } };
    },
  }, home);
  return {
    async authorize(scope, signal) {
      const proposal = questionScope(scope, ready);
      if (!proposal) return denied;
      const result = await native.authorize(proposal, signal);
      if (!result.ok) return denied;
      const decision = { ...result.value, scope };
      return validActiveHandoff(scope, decision) ? { ok: true, value: decision } : denied;
    },
  };
}
