# Phase 6 · Code council · 2026-12-13

Scope covers local package refusal, behavioral enforcement and release evidence. Independent Codex reviews after [recon](2026-12-13-parity-recon.md) and [owner preflight](2026-12-13-parity-preflight.md).

- Adversarial tester checked negative controls and test smells.
- Integration architect checked proper layers, clean architecture and packaging.
- Principal engineer checked maintainability, clean code and evidence quality.

## Verdicts

| Question | Adversarial tester | Integration architect | Principal engineer |
|---|---|---|---|
| Proceed? | Amend | Amend | Amend |
| Biggest risk | An invented empty answer | Matching incomplete packages | Confusing collection with execution |

## Adopted

| Change | Reason |
|---|---|
| Restore each CLI mutation, compare the intact fingerprint and reject missing or blank instructions and discovery drift | candidate.ts:77–99 hashes surviving files. Recovery assets have their own diagnostics. |
| Record selection identity and reply access. Keep a question parked without a decision. | question-history.ts:11–20 included a second turn even without an answer. board-command-fixture.ts:85–95 captures repeatedly. |
| Check registration, including spread tables, skipped calls and disconnected callbacks. Compare actual pass receipts separately. | pilot-workspace.git.test.ts:80 and record-plan-changes.git.test.ts:132–143 use loops. |
| Match all nine cross-mode names whole. Split release and adoption judgments. | workflow-parity.md:90–102 includes commas and ranges. pr-opening.md:24–34 requires independent evidence. |
| Include literal bracket access, resolver calls and harmless controls | runtime-boundaries.test.ts:25–45 checks only selected AST positions. |

## Limits

Keep the import scanner runtime-only. No general interpreter, package format, live trial or release change. No forks.
