# Phase 3f · merge-back caller review · December 12

Rank 15 of 36, lane S. Reconciled verified INT10 4f56e20e33bf8df9f986c2a917fed8334655240d with the six guidance changes from e9e2e62e6ed06727f2f826e6c1ad308eb68a6d4a. The new priority language and the checked 3f row coexist. Implementation, test registration and prior research are unchanged. Reused the [preflight](2026-12-12-int10-preflight.md) and [three-reviewer council](2026-12-12-int10-council-plan.md). Independent read-only caller and registration recon confirmed the following against the revised contract.

## Actual caller

“Oversee alpha and close the finished worker.” The normal alias forwards to spec. The allowlist in runtime/workflow-capabilities.ts:4 and check at runtime/codex/entry.ts:128 keep crew mode closed. Within skills/spec/tools, runtime/codex/crew-worker.ts:33–80 is the highest permitted caller for this outcome. The next wrapper requires installedWorkerHost at line 90. The separate proof path at line 220 only observes.

Tests enter crewWorkerPass through tests/crew-worker-lifecycle-fixture.ts:41–59 and tests/owned-worker-fixture.ts:38–64. Real controlCrew, start recording, workerTrial, reconnect, reconciliation and reservation persistence run. Only external observations and effects use fixtures. The synchronous check at crew/reservations.ts:86 and last observation at lines 181–195 protect release after a refresh. The proof is local and bounded by the supplied worker tree.

## Registration and checks

Bun discovers tests/owned-worker-control.test.ts and tests/owned-worker-archive.test.ts from the configured skills root. They cover exact interruption and targeted termination, live foreground and yielded jobs, independent descendant absence, later human input, failed control, modified receipts, repeated observations, one acknowledged archive and retained capacity. Confirm all 56 cases through both direct selection and the unfiltered fast run. The isolated linked Git case in tests/codex-worker-reconnect-git.ts:12–43 checks shared supersession. Its broader registration also starts installed labs and remains excluded. Combined evidence is under .git/finish3f.

The [installed checks](../../pr-opening.md#installed-acceptance-by-group) remain pending. Group S needs installed delegation, input and approval, recovery, live process and terminal evidence and archive acknowledgement. Keep 3g held, 3h refill separate, and all existing rollout, paired-writer, cross-host, full pre-PR and public delivery gates open. Promotion requires a separate exact grant.
