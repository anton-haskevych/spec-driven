import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { encodeReceiver } from "../runtime/codex/planning-review-receiver";
export { receiverArgs } from "../runtime/codex/planning-review-receiver";

// verifyPickup requires the byte-exact canonical first user message.
export function withReviewReceiver(rpc: ProbeRpc, args: readonly string[]): ProbeRpc {
  return {
    close: () => rpc.close(),
    request(method, params) {
      if (method !== "thread/start") return rpc.request(method, params);
      const developerInstructions = [
        "Private QA only, for the reserved independent local spec review root. Delegates follow their own assignments.",
        "Verify the exact cwd, clean commit, skill and revision in the first message. Use codex.ts only for --assets.",
        "Public review is disabled. For this trial use the private driver below for every step. Substitute the directory of the supplied SKILL.md.",
        "bun <skill-directory>/tools/tests/review-live.ts --receiver " + encodeReceiver(args),
        "Read its header before proceeding. Supply JSON on stdin. Use actual native spawn_agent calls for the returned tasks, council first, then all five specialists.",
        "Stop on refusal, incomplete evidence or uncertainty. Preserve the reservation. No substitute, publication, implementation or other launches.",
      ].join("\n");
      return rpc.request(method, { cwd: params.cwd, developerInstructions });
    },
  };
}
