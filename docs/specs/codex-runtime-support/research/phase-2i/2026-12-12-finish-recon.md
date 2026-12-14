# 2i · Rank 22 · Restart and board request recon

One phase-exec wave, two independent Codex explorers. caller_recon traced authorization and test_recon traced fixtures. Both completed read-only. Owner inspected both trees. Paths relative to skills/spec/tools at 75d3f67b, with original lines at 8ea7c666 where marked. The original four question notes and six checksummed logs cover the unchanged selector and record work.

## Seam

- runtime/codex/coordination-request.ts:71–105,146–170 has no question, source or card update branch. Public use remains gated in skills/spec/capabilities.md:7–36. No overlap with P's phase binding or I's planning changes.
- Original question-request.ts:94–109,153–174 matches the request but only passes the resolved operation and receipt. paired-questions.ts:35–59 verifies current blobs. board-decision.ts:111–124 assumes a phase. planning-decisions-native.ts:71–85,104–125,136–171 requires both copies of the previous message. active-capture.ts:339–354 emits observed restart evidence.
- Original question-list.ts:27–59 rechecks published state. questions/list.ts:16–22 projects away the qualified actors. card-source-preview.ts:53–110 checks the registered editor, card and source. paired-cards.ts:32–51,78–117 has pinned update support but only a source caller here. cards/source-doc.ts:30–49 preserves padded history.

## Reuse

Keep commands/managed-questions.ts:61–146, commands/managed-cards.ts:68–114 and managed-board.ts:61–89 in charge of writes. Reuse card flags and fields in commands/card/edit.ts:44–64, board-host.ts:20–40, board-invocation.ts:37–107, tests/board-command-fixture.ts:63–106 and tests/record-plan-changes.git.test.ts:125–136. Preserve phase approval and raw record extensions.

## Testing estimate

First run bun test ./skills/spec/tools/tests/coordination-request.test.ts. Expect parsing answer alpha q1 --if-version with the full blob to preserve all five arguments. Current result is undefined. Then exercise real restart, source, card, gate and plan history in a disposable Git fixture. The existing params receipt bypasses observed restart verification. Original question-request.ts:161–164 unconditionally opens a daemon, so provide history at the host boundary before positive tests. Keep live and mixed cases off. Board decision is 249 lines, previous lifecycle 237, command checks 222. Use dedicated fixture files. No filter changes.
