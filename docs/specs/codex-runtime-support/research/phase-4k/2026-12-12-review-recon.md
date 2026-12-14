# 4k · Review from one request

At 8819ea94 two independent read-only Codex explorers traced callers and registered tests. Paths below start in skills/spec/tools.

## Seam

- runtime/codex/planning-request.ts:121–155 routes to planning-review-receiver.ts:26–37, author-review.ts:184–230 and review-entry.ts:111–158. The input admits only a report. review-entry-decisions.ts:52–85 puts a digest in a question. review-replay.ts:116–157 parses verdicts. The paired adapter checks rethink separately in runtime/claude/review-findings.ts:40–44.
- Both baselines apply decisions, ledger and prose together. At 22e7ec7b review.md:287–332 handoff sends later. At 6e621674:303–359 docs policy controls delivery. At e23bce1e and this base published-review.ts:23–31 explicitly withholds it pending a second decision.
- runtime/claude/review-output.ts:26–58 waits for a hash after the final. review-findings.ts:66–101 and review-publication.ts:62–107 then wait for two more turns. managed-claude-review.ts:69–110 checks those restrictions.

## Reuse

Keep review-bridge.ts:75–135, review-checkpoint.ts:56–110, review-witness.ts:10–30 and publish/review-attempt.ts:7–25. Extend review-commit.ts:79–116 for exact scoped corrections. review-publication-git.ts:7–19 compares whole diffs but lines 30–41 project one blob.

## Testing estimate

Start with the registered shared review through planning-request using the disposable pilot and recorded sockets at tests/pilot-workspace.git.test.ts:79–80 and tests/shared-review-cases.ts:47–64. Run bun test pilot-workspace.git -t 'shared review once, transport loss after'. Expect the fork to demand formatted input or the receiver to reject corrections. Check turns and actual files together. Exercise no fork, late/missing seats, lost transport and independent readback. Keep old planning setup outside the review under test. Extract fixture logic from tests/author-review-cycle-cases.ts:173–229 (238 lines). Separate policy from Git and transcript I/O. No live evidence.
