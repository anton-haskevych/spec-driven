# 3gc · Code council

One joined request through scoped worker completion and restart. Three independent Codex reviewers read the phase, recon, owner preflight and source. No implementation delegated.

| Reviewer | Responsibility | Verdict |
|---|---|---|
| Workflow architect | Layers, maintainability and clean architecture | Bind enrollment to the original turn. Limit active writer verification to the exact worker. |
| Recovery engineer | Lifecycle invariants and code smells | Persist an intermediate archive witness after final observation under lease. |
| Integration specialist | Clean code and proof quality | Check both attributed tasks, releases and the actual wire frame even on lost acknowledgement. |

## Adopted

| Amendment | Evidence |
|---|---|
| Separate active run from dispatch identity, prioritize uncertain sends, keep healthy siblings eligible | crew-confirmation.ts:72 and joined-selection.ts:104–117 |
| Seal only after verified disappearance, hold conflicting rows | crew/reservations.ts:95–104 can still refuse the write |
| Remove controller suffix, generated answers and unconditional writer authorization. Keep a human question pending | tests/crew-joined-start-git.ts:137, crew-joined-socket.ts:42–58 and crew-board-git.ts:84–95 |
| Require attributable published progress against the original phase | worker-publication.ts:110–117 previously checked only ancestry |

## Not adopted

No final close before removal. That would make an interrupted write look complete. No product forks.
