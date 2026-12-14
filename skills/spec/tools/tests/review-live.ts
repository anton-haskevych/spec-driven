// Controller trial in a disposable, origin-free pilot. Verify the private scripts separately
// (tests are outside --assets). Keep the same isolated installer catalog alive throughout.
// bun <root>/skills/spec/tools/tests/review-live.ts <installer-home> <unix-socket> <revision> <original> <spec>
// In the author thread after planning-live ask, wait for the exact invite-review reply in
// the next native turn. Send {"action":"handoff"} once on stdin, report the acknowledgement
// and end the turn. The controller verifies a fresh root, pilot cwd and first turn against
// the reservation. Keep the idle author and delegates loaded. Never set CODEX_HOME or IDs.
//
// Only the reserved reviewer uses the --receiver command from thread creation in the pilot.
// Start with {"action":"review","slots":[4]} using actual available capacity in place of 4.
// On delegate, pass each task verbatim to spawn_agent with fork_turns="none" in parallel.
// Each child must run its exact assignment command first. Never supply IDs or
// rewrite a command. Require full output and native start/completion for that seat.
// Wait for independent reports. Replay every attempted task_name ("sent" or "timeout")
// and append actual capacity to slots for each new batch. Never replace a seat.
// Example after three sends with three slots available again:
// {"action":"review","slots":[3,3],"attempted":{"council_1":"sent","council_2":"sent","council_3":"sent"}}
// On verify-council, check the reports against the pilot. Add council with questions and
// verified context (phaseTable, graph, ledgerPaths array, playbooks and lessons).
// After all five specialists, verify findings and add synthesis.questions. At either stage
// use [] only if no forks. On decision, return question verbatim as the final answer and
// wait for a native reply. Replay all prior inputs. Follow native-review.md for the new
// reviews/YYYY-MM-DD-slug.md record. Include exact rows and submit synthesis.commit
// {path,text,edits} for the driver to save, including scoped corrections.
// Only committed proves completion. Check the scoped diff and clean status. On refusal,
// missing evidence or uncertain send, preserve the pilot and reservation and report the gap.
// No manual edits, fallback, relaunch, publication or activation.
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { deliverReview, receiverArgs, reviewStep } from "../runtime/codex/planning-review-receiver";
import { runLive } from "./planning-live";

async function invoke(args: string[], input: unknown) {
  if (args[0] === "--receiver") {
    if (args.length !== 2 || !args[1]) return;
    const decoded = receiverArgs(args[1]);
    if (decoded) return runLive(decoded, input, reviewStep);
    return;
  }
  return runLive(args, input, (scope, value) => {
    if (isRecord(value) && Object.keys(value).length === 1 && value.action === "handoff")
      return { action: "handoff", legacyProjectDir: scope.legacyProjectDir, spec: scope.spec };
    return reviewStep(scope, value);
  });
}

async function run(args: string[], input: unknown) {
  return deliverReview(await invoke(args, input), input);
}

if (import.meta.main) {
  const result = await run(Bun.argv.slice(2), parseJson(await Bun.stdin.text())).catch(() => undefined);
  console.log(JSON.stringify(result ?? { ok: false, kind: "blocked", reason: "Cannot verify private review fixture. Preserve the pilot." }));
  if (!result || result.kind === "blocked") process.exitCode = 1;
}
