# Board compatibility and offline replay

On December 12 the private integration checkout at `5172499c` passed 70 focused tests with 341 assertions and nine disposable Git cases with 207 assertions. The tests below cover the third phase 2e deliverable. Public shared writing is still disabled.

## What was verified

| Case | Result | Tests in `skills/spec/tools/tests/` |
|---|---|---|
| Files and board authority | A local file plan stays untouched when a board request cannot establish ownership. When both origin and cache are missing a frozen board plan cannot silently become an editable file plan. | `managed-plan.test.ts`, `record-write-safety.test.ts` |
| Layout mismatch | An unsupported newer record refused a phase edit and an owner edit. The tracked phase file and main history stayed unchanged. A managed request also refused stale project layouts and incomplete plan data. | `record-newer-layout.git.test.ts`, `managed-plan.test.ts` |
| Offline edits and reconnection | Two offline ticks stayed visible as pending, then synced together with the original evidence. A tick whose commit had left its branch stayed pending. A failed handoff remained local until one explicit retry. | `record-tick-offline.git.test.ts` |
| Actor and machine | In both host directions a different authorized session could drain previously approved work. The original actor stayed attached to the queued change. Substituting the peer as the actor blocked the send, even with the same bare ID. Neither participant’s stamp was replaced by the replay. | `spec-field-commands.git.test.ts`, `paired-offline.ts`, `record-replay.test.ts` |
| Conflicts and concurrency | A stale preview failed before sending. Retrying with fresh evidence preserved the independent change. A competing edit to the same field remained authoritative, and the conflicting local change stayed with its original owner. | `paired-offline.ts`, `managed-cards.test.ts`, `managed-plan.test.ts` |
| Unknown fields and destructive changes | Unrecognized fields survived edits. Whole-document removal with unknown data was refused. A lost acknowledgement preserved the banner. Only the original owner could remove a verified, unchanged refusal. | `record-export.git.test.ts`, `managed-export.test.ts`, `record-write-safety.test.ts` |

The [installed offline trials](../phase-6/2026-12-12-installed-workflows.md#offline-focus-change) and [simultaneous clients](2026-12-12-concurrent-hosts.md) exercise actual sessions on separate private builds. The Git cases use disposable origins and controlled host evidence. No test in this report authorizes a live write or establishes complete command parity.
