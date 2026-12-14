# Rank 50 · U · Local parity recon

At 0a39e23c two independent read-only Codex explorers traced packaging and registered behavior. The first wave resolved the boundaries. No host or test execution during recon. Paths below start at skills/spec/tools.

## Seam and reuse

- codex.ts:20–27 checks inspectCandidate before dispatch. runtime/codex/candidate.ts:41–99 hashes surviving files but omits the crew brief, legacy layout and two council references from required assets. tests/workflow-parity.test.ts:123–135 checks the source checkout. tests/codex-recovery-assets.test.ts:37–75 has the copied CLI, isolated environment and import graph we need.
- tests/workflow-parity.test.ts:27–97 reads Markdown via Bun. It checks only earlier phase subsets and omits cross-mode requirements. tests/runtime-boundaries.test.ts:7–61 and tests/real-git/scan.ts:17–56 cover different parts of the native dependency boundary. The latter intentionally erases types.
- Tests use real callers with external evidence supplied at the edge. See tests/crew-tick.git.test.ts:34 and crew-joined-refill-git.ts:182–221, crew-launch.git.test.ts:148, context-stored-runtime.git.test.ts:128, record-tick.git.test.ts:26–62, publish-merge-back.git.test.ts:190, record-plan-changes.git.test.ts:132–165, record-readers.git.test.ts:219–247 and pilot-workspace.git.test.ts:80. Follow registration through planning-prep-cases.ts:143–152. Test imports alone do not establish execution.
- board-command-fixture.ts:85–105 captures the same selection repeatedly. question-coordination.ts:99–118 and scoped-board.ts:15–45 distinguish a real answer from an explicit edit, with actor, exact child and replay checks. Compare prior passed cases and tested trees before selecting new Git runs.

## Testing estimate

First remove the crew brief from a disposable candidate. In codex-recovery-assets.test.ts run the existing cli with --assets. Expect refusal before discovery, currently success. Run bun test ./skills/spec/tools/tests/codex-recovery-assets.test.ts -t 'workflow package'. No new daemon or Git tier needed. Use the existing disposable board registration for interaction controls. Keep changes to the 240-line workflow-parity test small. Separate Markdown parsing from effects. Keep receipt verification external to the portable suite. No UI seam or new dependencies.
