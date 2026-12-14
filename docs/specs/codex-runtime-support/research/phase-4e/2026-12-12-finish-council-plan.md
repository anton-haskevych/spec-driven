# Phase 4e · Code council · 2026-12-12

Scope is recovery of e4d12c3a through exact quote readback and private same-session prep. Three concurrent independent Codex reviews of the adjacent finish recon, personal preflight and referenced code before implementation. No writes, tests or host calls by reviewers.

- source_policy reviewed record semantics, long-term maintainability and clean code.
- authority reviewed proper layers, clean architecture and recoverable approval.
- test_quality reviewed test fidelity, code smells and child isolation.

## Verdicts

| Question | source_policy | authority | test_quality |
|---|---|---|---|
| What hurts | Approve with changes to quote boundaries | Approve with changes to retry and refusal proof | Approve with changes to registration and isolation |
| Change | Separate canonical input and duplicate keys from exact reads | Check both actor mismatch and exact unpinned retry | Require explicit timeouts and the same registered collection |
| What bites | Legacy CRLF append | Consumed approval after staging | Child PATH escapes parent spawn guards |

## Adopted

- Keep quote validation, raw attribution equality and normalized role plus quote identity separate. Share canonical input validation across all three pinned consumers. Verify padded requests stop before selection. Confirmed cards/intents.ts:34–69 and launch/request.ts:16–20.
- Use the same framing convention on append and read. planning-entry-local.ts:79 always writes LF. Compare whole archive bodies, final CR and CRLF framing including user-supplied newlines. Prove list JSON through commands/card.ts:39.
- Include four recovered cases and the real private planning-request.ts path via tests/planning-prep-cases.ts:134. Remove redundant requireCapture distinction. Verify the approval-specific refusal, unchanged HEAD, index and bytes before allowing a positive control and separate research decision.
- tests/planning-live-cases.ts:69–77 spawns with inherited PATH and trims stdout. Use restricted tools for child processes, both recorded method sets, file reads and fixture cleanup. Avoid the mixed suite and push setup.

## Not adopted

None. No change to public activation, installation, board change workflow or scheduling. No forks.
