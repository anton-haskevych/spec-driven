# Rank 22 · 2i · Private board request proof

Worker session-fac9d550 in lane O, assigned by session-6e3cd068. Boot at 75d3f67b850fd891eb4f6fc5a803ec83b5a29fa3. The recovered second parent is 8ea7c666f9ffe45868c3ac2819283c20ddbb5e4d. Its diff matched before current changes. See [recon](2026-12-12-finish-recon.md), [preflight](2026-12-12-finish-preflight.md) and [council](2026-12-12-finish-council-plan.md). The original notes remain historical evidence.

## What was exercised

The private caller was runCoordinationRequest in skills/spec/tools/runtime/codex/coordination-request.ts. The registered record-plan-changes.git.test.ts cases use a fresh file-only repository per scenario. They provide recorded host capture, paired catalogs, session inventory and history. Real code resolves registration, verifies restart and approvals, takes the workspace lease and writes through managedBoard. No active host or live board was used.

- **exactQuestion** used the published question version for answer alpha q1 --if-version, then identical wording under q2. It refused the old ID, stale blob and old consent before unpark alpha q2. The first answer stayed unchanged.
- **refusedHistory** changed only the thread request, only paginated text, message identity, observed restart or active editor. Each case kept the ref, stamp and queue unchanged with zero new sends. Assertions check which reads happened. **lostQuestion** lost the acknowledgement after the write. The caller requested reconciliation, retained registration and refused reuse without another send.
- **gateQuestion** kept ordinary IDs separate from gate approval. A phase reply needed the exact gate code. The task remained unticked.
- **cardHistory** updated c96 at its reviewed version, rejected stale input and a different reply channel, and added both a defaulted source and an explicit evidence source. The original padded quote and new multiline quote survived. A task edit advanced the plan to version 2. The card, sources and answered question retained their blobs and the all-history list matched the saved answer and qualified actors. The first test expected standalone closure. board-end.ts:116–120 protects an existing execution registration. The corrected proof checks pending-end with the exact published SHA and active version 2 registration.

## Remaining gates

This is private application coverage. Public capabilities still exclude shared writes. Group O owns installed ordinary entry, real editor restart, paired compatibility, conflict recovery, PR observation and release proof. Verify both editors and a fresh install under separate authorization. Full pre-PR, live host, release and publication checks remain open. Original and current evidence stay separate. See the private finish2i receipts for exact tree and gate results.
