# Phase 5 delivery preflight

## Findings that change the plan

- commands/crew.ts:15 and commands/crew/crew-commands.ts:46,69–77 are also on the briefing path. Pass the entry signal through them. Reuse tests/crew-rotate.test.ts:52–69,123–137 for genuine rotation outcomes.
- tests/codex-entry.test.ts:138–149 supplies a string in place of all selection. It cannot establish eligibility. Keep the dispatch-count check and exercise the real producers. tests/published-status.test.ts:11–28 shows how to isolate the stdin process.

## Ownership and boundaries

The two entries need presentation. Command consumers need unchanged strings. dispatch.ts:146–150 already admits per-call options. Let a producer signal a selected workflow only on the successful branch. Avoid host imports in shared code (tests/runtime-boundaries.test.ts:12–23), persistent flags and a second parser. In context/packs.ts:44–51,97–108 the same phase status must govern display and eligibility. Keep restricted workers on their existing result. contexts with missing setup must retain the original failure.

## Amendments

1. Keep the eligibility decision at the producer. Pass it through the existing calls without changing raw command returns or the worker file. Leave local and published reads outside.
2. Reuse the opening shape from tests/workflow-parity.test.ts:61 as an independent packaged guide check. Verify the delivered paragraphs against source including punctuation. Distinguish a decoy after the boundary from a malformed opening.
3. Extend the proposed first test with a provisional route and invalid override. Exercise a quoted stop against a real one and check the final pack marker. Use the existing isolated crew and shell fixtures.

## Defaults applied

Use a per-invocation signal for initial presentation and leave launch rights unchanged.

## Forks for you

None.
