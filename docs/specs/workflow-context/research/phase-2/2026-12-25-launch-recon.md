# Phase 2 launch recon

One read-only wave covered review delivery and crew assignments. Paths below start in skills/spec/.

## Caller to result

- create.md:406, SKILL.md:261 and review.md:3 each send a review. native-entry.md:28–32 calls for observation but review.md ends at launch. tools/commands/launch.ts:41–51,68–89 selects the host and parses repeatable values. tools/launch/open-chat.ts:16–43 sends the ambiguous instruction, labels the blocks and looks up an uncertain send once. tools/runtime/codex/personas.ts:25–38 lists the ordered roles later. review.md:50–67,204,266–282,370–379 allows a missing report yet pre-fills five credits.
- tools/crew/launch-ports.ts:62–74 calls crew/prepare-worker.ts:68–79. crew/brief.ts:28–35 discards the distinction between phase and group for PR ownership. crew/start-request.ts:21–26,47–55 delivers the file on Claude and embeds it on Codex. runtime/codex/worker-history.ts:59–70 checks the assignment at line five and the original digest.
- tools/commands/crew/message-worker.ts:75–94 and crew/message-text.ts:18–35 keep sitter work on resume. native-entry.md:43–55 blurs both worker roles and rotation outcomes. oversee-crew.md:70–82,238–254 and babysit.md:19–35,59–71,158–175 already distinguish the separate cases.

## Reuse and first tests

Use the typed host in tools/tests/launch-command.test.ts:99–159. Run bun test ./skills/spec/tools/tests/launch-command.test.ts and expect an unguided request to lack a panel lead, council and five delegates. Pass literal multiline values with leading bullets, apostrophes and $HOME. Check the real shell separately. worker-start-requests.test.ts:19–79 pins the wrong Codex text and only checks Claude's filename. Exercise both deliveries. Reuse codex-first-message, crew-worker-message, crew-rotate, start-crew and two-rotations for continuity.

No affected TypeScript file approaches 250 lines. Keep new decisions in the pure text producers. No existing test observes an actual numbered handoff. A temporary source checkout with .git has its own hub (tools/core/from-source.ts:7–12, hub/files.ts:7). Verify both chats against that checkout and use only a folder origin.
