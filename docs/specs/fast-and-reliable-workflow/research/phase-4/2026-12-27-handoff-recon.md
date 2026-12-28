# Durable publication recon

## Seam
In skills/spec/tools, dispatch.ts:96–101 and commands/publish-docs.ts:13–43 capture before refresh but return only after named-save.ts:53 sends. commands/finish.ts:56–67 reuses capture. close/gather.ts:112–126 finds the local delta. close/verdict.ts:20–26 understands only board and branch sends. sessions/closings.ts:37–81 selects by key, even after replacement. sync/give-back.ts:31–82, commands/take-claim.ts:168–170, commands/release-claim.ts:28–36 and crew/crew-store.ts:59–65 can release independently. commands/launch.ts:41–73 derives the host from the caller and opens after placement, commands/crew/spec-branch.ts:38–63 cuts from the published base.

## Reuse
Keep scoped-docs.ts:62 and save-send.ts:35–90 for source selection, hooks and proposal reconciliation. Extend sync/start-sender.ts:11–24 wakeup separately from the board turn. Reuse launch/open-chat.ts:16 and crew/actions/launch.ts:59 identity callbacks. Terminal timeouts lack that proof.

## First test
Extend tests/finish-never-waits.test.ts:67 through dispatch with stale local evidence and strict Git answers for a named main save. Expect saved here and no network before delivery. Run bun test ./skills/spec/tools/tests/finish-never-waits.test.ts. Extend tests/give-back.test.ts:151 with a same-time replacement. Isolate remote delivery and host execution behind existing runners and callbacks. hub/schema.ts has 248 lines, factor table declarations. Avoid adding to tests/launch-worker.test.ts at 262 lines.
