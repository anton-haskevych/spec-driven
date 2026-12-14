# Rank 22/36 · 2i · Question selection recon

One phase-exec wave. Independent read-only Codex explorers recon_seam (contract and history) and recon_tests (fixtures, runtime and effects) both finished. No delegate edits, execution or further delegation. Owner checked the source. Paths below start at skills/spec/tools.

## Seam

- runtime/codex/question-request.ts:34–92 parses only phases. It reconstructs the current open question and binds the proposed operation to the caller, original turn, board and prompt. registered-question.ts:25–50 requires an execute registration for the right host, branch, user, spec and plan. runtime/claude/active-answer.ts:48–65 also uses the phase form. Preserve it. paired-questions.ts:35–59 reads exact blobs. field-request-guard.ts:13–32 pins board and queue.
- The paused WORK and inventory match c5963928a42ccb4b9034c0ddfa677fb8ba1a29bd with second parent 33c91706cbe821a71e8b245ba8865667f511c164 containing 555e3e5e7c86fae7ff77b061f515238dc8fc8f49. Recover only the scoped list and versioned ID selection ideas. 33c91706 only exposed card source arguments in this scope. Current board-action.ts:33–39 handles 2e task edits. Do not import the historical driver. board-decision.ts:100–105 checks the previous phase request literally, so restart with an ID needs serialized integration. Preserve refusal.
- card-source-request.ts:22–69 pairs quote, caller and saved proposal. card-source-preview.ts:55–102 binds assignment, stamp, role, card blob and tip. paired-cards.ts:32–51,78–117 pins updates and sources. commands/managed-board.ts:86–89 reports the actual attempted actor.
- Guard paths include crew-registry-read.ts:130–160 through observed capacity, distinct from machineCapacity at crew-registry-capacity.ts:206–218, and writer-pair.ts:96–104 through writer-host.ts:61–62. Never exercise default discovery. A supplied catalog alone does not isolate board-invocation.ts:43–61.

## Reuse

questions/read.ts:5–14 drops malformed paths. Compare counts before filtering questionRows (questions/list.ts:16–38). Reuse questionNumber, aboutOf, fullCommit, readWritablePlan, readRecordSnapshot and existing hashes. commands/managed-questions.ts:82–146 validates confirmed responder separately from original asker, refuses competing questions, enforces gate kind and patches the exact ID through questions/plans.ts:61–95. Never serialize a projection over history.

## Testing estimate

First red at tests/question-request.test.ts:5. Expect answer alpha q17 --if-version with a full blob to yield the exact ID and version. Run bun test ./skills/spec/tools/tests/question-request.test.ts. Then exercise two successive questions, stale pin and wrong responder using record-factories.ts:46–106, fake-record and managed-questions.test.ts:17–58. Assert durable history and unchanged refusals. Cover card versions and sources via paired-cards.test.ts:26–74 and managed-cards.test.ts:70–153. Bun 1.4.4, node:util deep equality, structuredClone and built-in hash functions suffice.

Missing isolated positive ID flow. Use a fresh file-only Git fixture and recorded authority. Avoid mixed question-command.git.test.ts:14–48 and card-command.git.test.ts:110–148 suites. real-git-allowlist.test.ts:27–77 controls registration. No near-cap files (170/51/100/77). Preview at question-request.ts:43–92 mixes I/O, proposal and formatting at the function cap. Separate pure selection and prompt assembly. No historical helpers or installed acceptance.
