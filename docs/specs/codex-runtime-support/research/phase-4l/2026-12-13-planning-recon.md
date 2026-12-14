# Planning decisions · independent recon, December 13

Two independent read-only Codex readers traced decisions and delivery in the clean 97137c85 checkout. Paths below start at skills/spec/tools.

## Seam

- planning-request.ts:121–131 under runtime/codex invokes author-review-cycle.ts:58–73. planning-entry.ts:40–65,148–231 assumes a fixed number of adjacent turns and refuses edits to saved briefs. planning-decisions.ts:32–65,83–94 expects generated replies. planning-entry-native.ts:33–62 binds the selected request.
- publication-request.ts:21–65 and author-review.ts:74–180 reconstruct the plan. published-review.ts:36–59, author-review-plan.ts:59–85, review-history.ts:75–97 and review-entry-native.ts:15–38 assume six published turns. review-recipient.ts:96–120 checks them again during findings delivery.
- Both 22e7ec7b prep.md:140,285 and 6e621674 prep.md:154,301 require correction and assent then allow stopping after research. create.md:75,95 and :79,99 respectively retain flow and phasing choices. The later offer keeps one session.

## Reuse

Use the existing private brief binding, paged native receipts, immutable Git reconstruction, author-bridge.ts:147–236 snapshot and planning-publication.ts:137–229 leases and readback. Keep 2v coordination-request.ts:230–234 through plan-apply.ts:184–237 and 4k's independent receiver. Avoid wider authority for local pilots.

## Testing estimate

Register in tests/pilot-workspace.git.test.ts:69–80 via planning-prep-cases.ts:142. Exercise copied planning-request with planningSession.next and invoke (planning-live-cases.ts:19–54) under isolated catalog and daemon. Expect natural assent to unblock research, presently refused. shared-review-cases.ts:32–54 requires two offers plus publication. Use review-route-fixture.ts:14–54 for one scoped offer and recorded launch, managed-plan-request.ts:59–119 for lost send. Select by test name after audit. Keep policy separate from I/O in planning-entry.ts (247 lines) and planning-decisions-native.ts (248).
