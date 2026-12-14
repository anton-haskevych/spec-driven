import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { validStart } from "../../sessions/proc-starts";
import { prepareClaudeFindings, type ClaudeFindingsCheck, type ReadClaudeSynthesis } from "../claude/review-findings";
import type { ReviewDestination } from "../claude/review-publication";
import { claudeReviewPanel } from "../claude/review-panel";
import type { ReadReviewWitness, ReviewRequestWitness } from "../claude/review-witness";
import { sameSource, sessionKey } from "../identity";
import type { SessionRef } from "../sessions";
import { readCodexInstallation, type CodexInstallation, type CodexInstallationReader } from "./installation";
import { planClaudeReview, recheckClaudeReview, type ClaudeReviewHost, type ClaudeReviewPlan } from "./managed-claude-review";
import { reviewToken } from "./managed-review-binding";
import type { PlanningTransition } from "./planning-transition";

export interface ClaudeReceiptHost extends ClaudeReviewHost {
  codex: CodexInstallationReader;
  destination?: ReviewDestination;
  readClaudeSynthesis?: (witness: ReadReviewWitness) => ReadClaudeSynthesis;
}

// The controller must observe the original root and first request independently
// of the preload and JSONL. A terminal send acknowledgement has no such data.
export interface ClaudeReviewDelivery {
  attempt: string;
  invitation: ClaudeReviewPlan;
  kind: "fresh-root";
  ref: SessionRef;
  pid: number;
  procStart: string;
  cwd: string;
  firstTurn: string;
  promptId: string;
  prompt: string;
}

type ReadDelivery = (signal: AbortSignal) => Promise<Result<ClaudeReviewDelivery>>;
const missing = { ok: false, reason: "Cannot verify the original Claude review request. Preserve the invitation and both checkouts." } as const;

function matches(witness: ReviewRequestWitness, invitation: ClaudeReviewPlan, after: number, now: number) {
  const { caller, firstTurn, promptId, prompt, request } = witness;
  const { cwd, spec } = invitation.target;
  const { root, revision, version } = invitation.reviewer.installation;
  const started = Date.parse(caller.procStart + " UTC");
  return caller.kind === "claude-entry" && reviewToken(caller.selectionId) && sameSource(caller.ref.source, CLAUDE_CODE_SOURCE)
    && reviewToken(caller.ref.id) && Number.isSafeInteger(caller.pid) && caller.pid > 1
    && validStart(caller.procStart) && started > after && started <= now
    && caller.cwd === cwd && caller.common === join(cwd, ".git") && caller.gitDir === caller.common
    && isDeepStrictEqual(caller.assetsAtEntry, { root, version, revision })
    && request === "review " + spec && prompt === invitation.entry.prompt && reviewToken(firstTurn) && reviewToken(promptId);
}

// Keep the original author turn open. Retain this one-shot reader in memory,
// including the free-checkout observations, before releasing the invitation.
export async function openClaudeReviewReceipt(input: PlanningTransition, reviewTurn: string, host: ClaudeReceiptHost) {
  try {
    const transition = structuredClone(input);
    const { readClaudeSynthesis: bindSynthesis, runner, destination } = host;
    const { cwd, revision } = transition;
    const seen = new Set<string>();
    let installed: CodexInstallation | undefined;
    async function catalog() {
      const read = await readCodexInstallation({ cwd, revision, source: host.codex.source }, host.codex);
      if (!read.ok || read.value.root !== host.assets.root || read.value.version !== host.assets.version) return false;
      installed ??= structuredClone(read.value);
      return isDeepStrictEqual(read.value, installed);
    }
    const plan = await planClaudeReview(transition, { action: "confirm", reviewTurn }, { ...host, async refreshSessions() {
      if (!await catalog()) return missing;
      const live = await host.refreshSessions();
      if (live.ok) for (const row of live.value.sessions) seen.add(sessionKey(row.ref));
      return live;
    } });
    if (!plan.ok || plan.value.kind !== "invitation-only" || !installed) return missing;
    const invitation = plan.value;
    const after = Date.parse(host.now());
    if (!Number.isFinite(after)) return missing;
    const attempt = crypto.randomUUID();
    let used = false;
    const receive = async (delivery: ReadDelivery, witness: ReadReviewWitness, projectCouncil?: readonly string[]) => {
      if (used) return missing;
      used = true;
      try {
        const signal = AbortSignal.timeout(30_000);
        const first = await witness(signal);
        if (!first.ok) return missing;
        const pin = structuredClone(first.value);
        const { caller: { ref, pid, procStart, cwd }, firstTurn, promptId, prompt } = pin;
        if (pin.calls.length || seen.has(sessionKey(ref)) || !matches(pin, invitation, after, Date.parse(host.now()))) return missing;
        const expected: ClaudeReviewDelivery = { attempt, invitation, kind: "fresh-root", ref, pid, procStart, cwd, firstTurn, promptId, prompt };
        const readClaudeSynthesis = bindSynthesis?.(witness);
        const inspect = async (check?: ClaudeFindingsCheck, cancel = AbortSignal.timeout(30_000), snapshot?: ReviewRequestWitness) => {
          const live = async () => {
            if (check) {
              const draft = await readClaudeSynthesis?.(cancel, structuredClone(check.synthesis.panel));
              if (!draft?.ok || !isDeepStrictEqual(draft.value, check.synthesis)) return false;
            }
            const original = await delivery(cancel);
            if (!original.ok || !isDeepStrictEqual(original.value, expected) || !await catalog()) return false;
            const active = await witness(cancel, check && "findings");
            if (!active.ok || (check && !isDeepStrictEqual(active.value, check.synthesis.source))) return false;
            const { output, calls, ...entry } = active.value;
            if (!isDeepStrictEqual({ ...entry, calls: [] }, pin)) return false;
            snapshot ??= structuredClone(active.value);
            return !cancel.aborted && isDeepStrictEqual(active.value, snapshot);
          };
          if (await recheckClaudeReview(transition, invitation, { ref, live, check }, host) && !cancel.aborted) return snapshot?.calls;
        };
        if (!await inspect(undefined, signal, pin)) return missing;
        const receipt = { kind: "received", attempt, invitation, reviewer: ref, firstTurn, promptId } as const;
        const panel = claudeReviewPanel(receipt, inspect, projectCouncil, readClaudeSynthesis &&
          ((evidence, current) => prepareClaudeFindings(evidence, current, readClaudeSynthesis, runner, destination)));
        return { ok: true, value: structuredClone(receipt), panel } as const;
      } catch { return missing; }
    };
    return { ok: true, value: { attempt, invitation: structuredClone(invitation), after, receive } } as const;
  } catch { return missing; }
}
