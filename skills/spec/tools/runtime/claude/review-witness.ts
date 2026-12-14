import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import { isRecord } from "../../core/frontmatter";
import { SPEC_NAME } from "../../launch/title";
import { defaultClaudeHome } from "../../sessions/live";
import { captureActiveClaude, type ClaudeCaptureDeps, type ClaudeEntryReceipt } from "./active-capture";
import { prepareClaude } from "./launch";
import { readPickupTurns } from "./pickup-authority-transcript";
import { reviewCalls, type ClaudeAgentCall } from "./review-calls";

export interface ReviewRequestWitness {
  caller: ClaudeEntryReceipt;
  request: string;
  firstTurn: string;
  promptId: string;
  prompt: string;
  file: string[];
  calls: ClaudeAgentCall[];
  output?: { turns: NonNullable<Awaited<ReturnType<typeof readPickupTurns>>>["turns"]; finals: string[] };
}

export type ReadReviewWitness = (signal: AbortSignal, stage?: "findings") => Promise<Result<ReviewRequestWitness>>;
const missing = { ok: false, reason: "Cannot verify the active Claude review entry and its first request." } as const;

// Only the special findings read may advance past the original request.
// The controller can replay this same parser against its marked trial home.
export async function reviewTranscript(home: string, caller: ClaudeEntryReceipt, request: string,
  cancel: AbortSignal, stage?: "findings"): Promise<ReviewRequestWitness | undefined> {
  const { calls, observe } = reviewCalls();
  const finals: string[] = [];
  const transcript = await readPickupTurns(home, caller.cwd, caller.ref.id, cancel, row => {
    observe(row);
    const message = row.message;
    if (!isRecord(message) || !Array.isArray(message.content)) throw Error("Invalid review message");
    const block = message.content[0];
    if (row.type === "assistant" && isRecord(block) && block.type === "text" && typeof row.uuid === "string")
      finals.push(row.uuid);
    else if (finals.length) throw Error("Unexpected activity after panel");
  }, stage);
  if (!transcript || cancel.aborted) return;
  const { turns, file } = transcript;
  const initial = turns[0];
  if (!initial || initial.promptIndex !== 1 || initial.turnIndex !== 1
    || (stage ? ![1, 2].includes(turns.length) || finals.length !== turns.length : turns.length !== 1)) return;
  return { caller, request, firstTurn: initial.id, promptId: initial.promptId, prompt: initial.text, file, calls,
    ...(stage && { output: { turns, finals } }) };
}

// Run inside the installed Claude context preload. Keep the capture alive
// through confirmation. The transcript corroborates the controller's own
// first request observation and cannot select a session or grant approval.
export async function witnessClaudeReview(stdin: string, deps?: ClaudeCaptureDeps): Promise<Result<ReadReviewWitness>> {
  try {
    const request = stdin.replace(/\n$/, "");
    const spec = request.slice("review ".length);
    if (!SPEC_NAME.test(spec) || request !== "review " + spec) return missing;
    const command = prepareClaude({ subCommand: "review", spec, hold: false }, {});
    if (!command.ok) return missing;
    const home = deps?.claudeHome ?? defaultClaudeHome({});
    const signal = AbortSignal.timeout(10_000);
    const active = await captureActiveClaude(signal, deps);
    if (!active.ok) return missing;
    const caller = active.value.receipt;
    const first = (cancel: AbortSignal, stage?: "findings") => reviewTranscript(home, caller, request, cancel, stage);
    const initial = await first(signal);
    if (!initial || initial.calls.length || initial.prompt !== command.value.prompt) return missing;
    const read: ReadReviewWitness = async (cancel, stage) => {
      try {
        const refreshed = await active.value.refresh(cancel);
        const current = refreshed.ok && isDeepStrictEqual(refreshed.value, caller) && await first(cancel, stage);
        if (!current) return missing;
        const { output, calls, ...entry } = current;
        if (isDeepStrictEqual(initial, { ...entry, calls: [] }))
          return { ok: true, value: structuredClone(current) };
      } catch { return missing; }
      return missing;
    };
    return { ok: true, value: read };
  } catch { return missing; }
}
