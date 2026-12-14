import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import { handoffQuestion, type StageB } from "./handoff-authority-question";
import { validClaudeHandoff, type ClaudeHandoffAuthority } from "./paired-handoff";
import { validClaudeDecision } from "./paired-progress-entry";
import { readPickupTurns } from "./pickup-authority-transcript";

const refused = { ok: false, reason: "Verify the Claude pickup, exact handoff request and independent controller approval." } as const;

export function claudeHandoffPreview(read: ClaudeHandoffAuthority["read"], ready: StageB, home: string): ClaudeHandoffAuthority & {
  question(): Result<string>;
} {
  const stageB = structuredClone(ready);
  let prepared: Result<string> = refused;
  return {
    read,
    async authorize(input, signal) {
      prepared = refused;
      try {
        const scope = structuredClone(input);
        const { cwd, ref } = scope.caller;
        const transcript = await readPickupTurns(home, cwd, ref.id, signal);
        const question = transcript && handoffQuestion(scope, stageB, transcript, "question");
        if (question && !signal.aborted && isDeepStrictEqual(input, scope)) prepared = { ok: true, value: question };
      } catch { return refused; }
      return refused;
    },
    question: () => prepared,
  };
}

// Scripted PTY input can carry the same native labels as a person. Require both sources on every guarded read.
export function claudeHandoffAuthority(independent: ClaudeHandoffAuthority, home: string): ClaudeHandoffAuthority {
  let pinned: string | undefined;
  return {
    read: independent.read.bind(independent),
    async authorize(input, signal) {
      try {
        if (signal.aborted) return refused;
        const scope = structuredClone(input);
        const result = await independent.authorize(structuredClone(scope), signal);
        if (!result.ok || signal.aborted || !validClaudeDecision(scope, result.value)) return refused;
        const decision = structuredClone(result.value);
        const { cwd, ref } = scope.caller;
        const transcript = await readPickupTurns(home, cwd, ref.id, signal);
        if (!transcript || signal.aborted || transcript.current.id !== decision.turn
          || !isDeepStrictEqual(input, scope) || !isDeepStrictEqual(result.value, decision)) return refused;
        const active = scope.selectionId === decision.stageB.pickup.scope.receipt.selectionId
          && handoffQuestion(scope, decision.stageB, transcript, "handoff");
        const evidence = active || (validClaudeHandoff(scope, decision)
          && handoffQuestion(scope, decision.stageB, transcript, "reply"));
        if (!evidence) return refused;
        const key = JSON.stringify([evidence, transcript.current, scope.caller.selectionId]);
        if (pinned && pinned !== key) return refused;
        pinned = key;
        return { ok: true, value: decision };
      } catch { return refused; }
    },
  };
}
