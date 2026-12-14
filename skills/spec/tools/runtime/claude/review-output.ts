import { validReviewEdits } from "../codex/review-commit";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { reviewAnswers } from "../codex/review-entry-decisions";
import type { SessionRef } from "../sessions";
import type { ReadClaudeSynthesis } from "./review-findings";
import type { ClaudePanel } from "./review-panel";
import type { ReadReviewWitness } from "./review-witness";

export interface ClaudeFindingsInput {
  ref: SessionRef;
  turn: string;
  promptId: string;
  text: string;
}

export type ReadFindingsInput = (signal: AbortSignal) => Promise<Result<ClaudeFindingsInput>>;
const missing = { ok: false, reason: "Verify the Claude final, fork answers and current findings request." } as const;
const digest = (text: string) => Bun.CryptoHasher.hash("sha256", text, "hex");

// The independent observation and transcript must agree on the actual final,
// including its original turn. No follow-up message supplies the artifact.
export function claudeOutput(witness: ReadReviewWitness, input: ReadFindingsInput): ReadClaudeSynthesis {
  return async (signal, panel) => {
    try {
      const observed = structuredClone(await input(signal));
      if (!observed.ok || signal.aborted) return missing;
      const active = await witness(signal, "findings");
      if (!active.ok || signal.aborted) return missing;
      const { caller } = active.value;
      const output = active.value.output?.turns;
      const current = output?.at(-1);
      const final = current?.final;
      if (!output || !current || !final || ![1, 2].includes(output.length)
        || !isDeepStrictEqual(caller.ref, panel.receipt.reviewer)
        || !isDeepStrictEqual(observed.value, { ref: caller.ref, turn: current.id, promptId: current.promptId, text: final })) return missing;
      const first = output[0];
      if (first?.id !== panel.receipt.firstTurn || first.promptId !== panel.receipt.promptId
        || first.text !== panel.receipt.invitation.entry.prompt || caller.cwd !== panel.receipt.invitation.target.cwd
        || digest(JSON.stringify(active.value.calls)) !== panel.assignmentDigest) return missing;
      const draft = parseJson(final);
      if (!isRecord(draft) || !isRecord(draft.artifact) || !Array.isArray(draft.questions)
        || !draft.questions.every((q): q is string => typeof q === "string")) return missing;
      const { path, text, edits } = draft.artifact;
      const questions: string[] = draft.questions;
      if (typeof path !== "string" || typeof text !== "string" || (edits !== undefined && !validReviewEdits(edits))) return missing;
      const artifact = edits ? { path, text, edits } : { path, text };
      if (final !== JSON.stringify({ questions, artifact }) || (questions.length
        ? output.length !== 2 || output[0]?.final !== questions.join("\n") : output.length !== 1)) return missing;
      const decisions = questions.length ? reviewAnswers(questions, current.text) : [];
      return { ok: true, value: { panel, questions, decisions, artifact, source: active.value } };
    } catch { return missing; }
  };
}
