# Start evidence, 2026-12-29

At 83380aa9, paths relative to skills/spec/tools. Read exports with rg because ast-grep outline was unavailable.

- commands/crew/preview-crew.ts:124 and crew-board.ts:132 use initialPicks and tick-selection.ts:64. Named launch-worker.ts:74 and crew-board.ts:216 use second-look.ts:21 after placement. start-check.ts:168 returns to selectWork. Board rows come through board/lanes.ts:152 and ready/ready-set.ts:54. Retries can bypass rows via tick-selection.ts:207.
- crew/actions/launch-cloud.ts:29 places, checks and claims before publishing. crew/claim-for-worker.ts:49 asks plan/release-request.ts:78 about only the selected subject. commands/crew/cloud-steps.ts:67 gives independent branches no sources. crew/prepare-cloud-branch.ts:40 then skips all integration. The last layout check at cloud-steps.ts:105 precedes the branch cut.
- plan/state-source.ts:79 and :118 expose phaseMerged from plan/delivery-history.ts:27. The underlying merges carry default-branch SHAs. A task reopened under a deployment date needs openAfterDeploy. A required check comes from graph/nodes.ts:106.

First red in tests/ready.test.ts will compare plain and strong waits on a closed producer with retired code and optional obligations. ready/refs.ts:53 invents deployment from closure and accepts an empty set of merges. Repeat with an active producer. Use crew-in-hub and controlled Git for placement and claim races. tests/launch-worker.test.ts already has 262 lines, so use a sibling for new launch cases.
