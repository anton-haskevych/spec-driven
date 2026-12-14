# Fresh review launch, December 12

Independent read-only Codex explorers route_recon and test_recon inspected the accepted 8567b2cd checkout. One wave settled the caller, state and fixture questions. Paths below start in skills/spec/tools.

## Seam

- runtime/codex/planning-request.ts:108–126 calls planning-review.ts:51 directly. runtime/codex/interactive-controller-run.ts:104–113 and launch/interactive-request.ts:230–239 route only private PR and prep. launch/continuation-entry.ts:235–246 assumes two different workspaces. An independent reviewer stays in the same pilot with an idle author.
- runtime/codex/author-review.ts:45–127 verifies actual author turns and scoped Git changes before entry.ts:60. pickup.ts:110–158 reserves one transition and checks the successor. pickup-native.ts:55–80 sends text and trusts an acknowledgment. The stricter missedReviewTurn at 104 also assumes one item. review-history.ts:33–42 enforces that shape on reviewer decisions.
- planning-review-receiver.ts:79–101 adds the receiver command without changing permissions. planning-review.ts:36–49 pins the invocation before sending. review-entry.ts:110–152 verifies the idle author and orientation before the real panel.

## Reuse

Use routing.ts:84 host selection, interactive-port.ts:87–145 loaded IDs, full empty root read and one send, interactive-terminal.ts:25 deadline, and review-evidence.ts:7 UUID normalization. Keep the pickup reservation and 4h evidence chain. Separate connection identity from native turn proof. No second prep workspace, worker slot or publication. The two predecessor reviews remain applicable to unchanged behavior.

## Testing estimate

Start with the existing installedReviewRoute registered by tests/pilot-workspace.git.test.ts:70. In tests/planning-review-cases.ts:68–100 assert the recorded lost-reply delivery contains the exact review brief plus canonical skill. Current turn has text alone. Use bun test ./.git/3o/registered.git.test.ts with isolated Git pairs, executing imported registered cases directly. The mixed-host suite and normal push setup in tests/git-repo.ts:80–102 are outside the run. tests/author-review-cycle-host.ts:45–81 needs named durable roots and pre-send empty history. Keep the package free of test drivers. Separate fast tests for parsing, identity, history substitution and acknowledgment errors.

Existing files at risk include interactive-request.ts (249), continuation-entry.ts (246), pickup.ts (235), planning-review-cases.ts (242) and the oversized pilot registration. Reuse the registration and extract test setup where needed. The launch crosses filesystem, native client and Git boundaries already covered by the disposable fixture. Keep request mapping pure. Do not copy approval logic or weaken single-text decision checks.
