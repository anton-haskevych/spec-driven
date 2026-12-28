# Phase 3 recon, 2026-12-27

Paths below start at skills/spec/tools.

## Seam

- commands/publish-docs.ts:20-37 captures under workspaces/main-folder-turn.ts:26 and calls publish/named-save.ts:55. publish/save-attempt.ts:51 reserves the sender before publish/named-save.ts:36 pins main. A second live process then fails at publish/publications.ts:36. The same PID can replace the key. publish/save.ts:45-82 reuses an older tip across a feature push. publish/resolve-docs.ts:119 also sends to main.
- plan/lane-delivery.ts:34 and crew/deliver-lane.ts:51 both call publish/publish.ts:28-48. Its push runs hooks, parses stderr and lacks an expected tip. core/land-spec-field.ts:26 calls core/land-on-main.ts:26-46, whose asynchronous plan and conditional push run under core/land-on-ref.ts:43-68. Unknown delivery currently reads like nothing was written.
- commands/finish.ts:56-91 forwards text. close/finish.ts:27-48 can call send twice with unchanged facts, duplicating even a cached refusal.

## Reuse

hub/change.ts:100 and hub/lease.ts:13-42 offer process recovery and epochs. hub/project-id.ts:14 groups clones. publish/save-scope.ts:25 keeps exact authorization separate. Reuse publish/save-send.ts:48 for ancestry semantics and publish/publications.ts:70 for atomic credit. Extract reply decisions from Git I/O at core/remote-push.ts:31.

## Testing estimate

Extend tests/save-send.test.ts:8 with server old-value races. Run bun test ./skills/spec/tools/tests/save-send.test.ts and expect race where rejected is returned. For overlap, use the real test hub with distinct sender identities, a suspended hook and a simulated origin. tests/publications.test.ts:8 has live identities but no hook barrier. Check fresh parents, one hook per document, uninterrupted pending evidence and unrelated progress. Count sends and results in tests/close-finish.test.ts:80. Keep new work outside publish/resolve-docs.ts (232 lines) where possible.
