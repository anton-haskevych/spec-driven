# Phase 1 publication recon

Paths below start at skills/spec/tools.

## Caller to result

dispatch.ts:92,127-136 refreshes before commands/publish-docs.ts:10-17 reads just the first argument. commands/finish.ts:52-68,88-91 refreshes cold state independently. close/points.ts:108 drops companions. publish/save.ts:15-38 syncs and pushes main wholesale while publish/save-attempt.ts:47-77 holds a folder turn. publish/save-send.ts:36-101 credits normal and lost replies. publish/publications.ts:47 clears progress without keeping path evidence.

publish/resolve-docs.ts:81-155 selects after fetch and sends the resolution itself. publish/resolve-docs-sides.ts:41-54 advances main. close/gather.ts:43-58,108-129 and workspaces/changes.ts:73-90 use branch history. commands/session.ts:37 and publish/sync-main.ts:73-82 suggest resolving any conflict.

## Reuse

Keep feature ancestry and whole pushes. Reuse core/spec-folders.ts:19-34, commands/close-check.ts:40-48, publish/commit-onto.ts:9-33, core/merge-tree.ts:10 and plan/push-gate.ts:25-35. Keep the accepted source and destination per path. Separate pure path selection from Git and from save progress.

## Testing estimate

Extend tests/publish-commands.git.test.ts:17-30,153-165 through dispatch. Inject isolated runners at refresh, advance HEAD, and assert that remote main has just the requested changes over one parent. Run bun test ./skills/spec/tools/tests/publish-commands.git.test.ts -t 'mixed main'. Expect the old whole checkout refusal to leave the remote unchanged. Fixtures need a marker for close. Reuse tests/close-gather.test.ts:80-84,143 for failed reads. Split the 296-line tests/publish.git.test.ts before extending its main case at 280. Its fixture and tests/save-recovery.ts already support conflicts and lost replies. Keep publication policy outside the 215-line resolver.
