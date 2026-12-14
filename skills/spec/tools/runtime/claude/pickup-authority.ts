import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import { defaultClaudeHome } from "../../sessions/live";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { pickupOffer } from "../pickup-offer";
import { resumeChoice } from "../resume-choice";
import { sameSession, sameSource } from "../identity";
import { validClaudePickup, type ClaudePickupAuthority } from "./paired-confirm";
import { claudeResumeTarget } from "./paired-context";
import { readPickupTurns } from "./pickup-authority-transcript";

type Scope = Parameters<ClaudePickupAuthority["read"]>[0];
export type PickupTranscript = NonNullable<Awaited<ReturnType<typeof readPickupTurns>>>;
type Pair = Pick<PickupTranscript, "current" | "previous" | "file">;
type Orientation = NonNullable<ReturnType<typeof orientation>>;

const refused = { ok: false, reason: "Cannot verify the separate Claude resume decision. Repeat Stage A in the same checkout." } as const;
const hash = (text: string) => Bun.CryptoHasher.hash("sha256", text, "hex");

function orientation(scope: Scope, transcript: Pair) {
  const { action, receipt: { selectionId, ...caller }, ...target } = scope;
  const { confirmation: pin, request, packDigest } = target;
  const resume = claudeResumeTarget(request);
  const prompt = action === "resume" ? transcript.current : transcript.previous;
  if (!resume || !prompt || resume.spec !== pin.spec || resume.phase !== pin.phase || caller.cwd !== pin.cwd
    || !sameSource(caller.ref.source, CLAUDE_CODE_SOURCE) || !sameSession(caller.ref, pin.own)
    || !/^[0-9a-f]{64}$/.test(packDigest) || !scope.generation || !selectionId) return;
  const text = request.replace(/\r?\n$/, "");
  if (/[\r\n]/.test(text) || prompt.text !== text) return;
  const { id, promptId, promptIndex, turnIndex } = prompt;
  const offer = pickupOffer(caller.common, caller.ref, id, [target, caller, transcript.file, id, promptId, promptIndex, turnIndex]);
  const start = scope.firstStart;
  const question = [
    (start ? "Start " : "Resume ") + pin.spec + " phase " + pin.phase + " on " + JSON.stringify(pin.branch) + " in " + JSON.stringify(pin.cwd) + "?",
    ...(start ? ["The published plan at " + pin.main + " completed phase " + start.prior + ". Current branch commit " + pin.head + "."] : []),
    start?.step === "sync"
      ? "Reply “Yes, sync” to reserve this phase temporarily, sync the published docs without changing the tree, publish the branch and stop."
      : "This will claim the phase on origin and start shared execution. Other approvals still apply.",
  ].join("\n\n");
  return { packDigest, question, offer };
}

export function confirmedPickup(scope: Scope, pair: Pair) {
  if (scope.action !== "confirm") return;
  const expected = orientation(scope, pair);
  const { previous, current } = pair;
  const phase = scope.confirmation.phase;
  if (!expected || !previous?.final || !expected.offer.current()
    || resumeChoice(current.text, phase, scope.firstStart?.step) !== phase) return;
  const suffix = "\n\n" + expected.question;
  if (!previous.final.endsWith(suffix) || hash(previous.final.slice(0, -suffix.length)) !== expected.packDigest) return;
  const value = { scope, turn: current.id, completed: previous.id, kind: "confirmed-resume", approved: true, unanswered: false } as const;
  if (validClaudePickup(scope, value)) return value;
}

export function claudePickupAuthority(home = defaultClaudeHome({})): ClaudePickupAuthority & {
  stageA(pack: string): Result<string>;
} {
  let prepared: Orientation | undefined;
  let pinned: string | undefined;
  return {
    async read(input, signal) {
      prepared = undefined;
      try {
        const scope = structuredClone(input);
        const { receipt: { ref, cwd }, action } = scope;
        if (signal.aborted || !sameSource(ref.source, CLAUDE_CODE_SOURCE)) return refused;
        const transcript = await readPickupTurns(home, cwd, ref.id, signal);
        if (!transcript || signal.aborted || !isDeepStrictEqual(input, scope)) return refused;
        const { current, previous } = transcript;
        const turn = current.id;
        const key = hash(JSON.stringify([scope, transcript.file, current, previous]));
        if (pinned && pinned !== key) return refused;
        if (action === "resume") {
          const expected = orientation(scope, transcript);
          if (!expected) return refused;
          const value = { scope, turn, kind: "orientation" } as const;
          if (!validClaudePickup(scope, value)) return refused;
          pinned = key;
          prepared = expected;
          return { ok: true, value };
        }
        const value = confirmedPickup(scope, transcript);
        if (!value) return refused;
        pinned = key;
        return { ok: true, value };
      } catch { return refused; }
    },
    stageA(pack) {
      if (!prepared || hash(pack) !== prepared.packDigest || !prepared.offer.show()) return refused;
      return { ok: true, value: pack + "\n\n" + prepared.question };
    },
  };
}
