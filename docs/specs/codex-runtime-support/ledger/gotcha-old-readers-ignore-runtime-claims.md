---
kind: gotcha
applies-to: [phase 2+]
created: 2026-11-08T19:10:00-08:00
---

# Older Claude readers cannot safely judge Codex claims

2.51.0 claimStatus compares sessionId only with Claude liveness and can judge a Codex claim closed. Adding a runtime field is not sufficient compatibility. Require a writer-contract activation barrier and compatible fresh sessions before mixed-runtime writes. Unsafe downgrade is refused while qualified claims/workers remain. Evidence: tools/claims/rules.ts:35–42 and claims/store.ts:41–64.

Review refinement: a new marker cannot constrain old code. Require a proved managed installation/entry/resume cutover before enabling mixed writes. Run actual 2.51.0 reader tests; arbitrary manually invoked historical copies are unsupported. If supported native reentry cannot be fenced, park mixed activation for a design decision.

Phase 1 execution evidence: `tools/tests/fixtures/runtime-2.51.0/` freezes seven actual 22e7ec7 reader modules, with import-only relocation and original SHA-256 provenance. `runtime-legacy-readers.test.ts` demonstrates old takeover/release identity hazards and old prune nomination with absent/unreadable claims in disposable local Git fixtures. A readable closed pending claim still protects its tree; do not overstate the prune hazard. These tests are not a native CLI/desktop resume fence or an installation cutover proof.

Phase 2 clone-isolation evidence extends that exact enumerator: with the same local origin and HEAD, a linked worktree is actually nominated but an exclusive separate clone is absent from the legacy worktree enumeration and candidate set. Canonical common directories differ; no removal runs. A pilot must retain that boundary and verify its actual roots; this does not enable same-common-directory use or replace Phase 2d cutover.

## Native resume can change the selected plugin

In the [2.74.0 trial](../research/phase-2d/2026-12-11-release-2.74.0.md), the same Claude Code session refused a future writer floor when explicitly resumed on the candidate. Ordinary resume loaded 2.72.0. This repeated the earlier 2.73.0 result. A stable session ID does not establish which code will run next. Verify the actual package on each supported entry and maintenance route before mixed activation. Never infer compatibility from the initial install or the presence of a marker.

In the [2.75.0 retry](../research/phase-2d/2026-12-11-native-reentry.md), ordinary Claude resume ran a compatible copy. An already loaded client could still retain earlier paths. An older detached cleanup removed a merged test worktree despite an incompatible floor. Inspect each process separately. For current cleanup, preserve the scanned head through application, since a new local commit leaves a clean worktree.

## One session can have more than one live process

A parked process can still occupy its original checkout while a newer process with the same session ID works elsewhere. Keep the newest row for display. Check each live process before deleting a worktree, including after a slow preview. Failed process discovery cannot establish vacancy.

The [cutover review](../research/phase-2d/2026-12-11-cutover-review.md) identified both cases. On the 2.76.0 implementation, separate disposable Git trials observed removal of a merged worktree and its branch when a newer process masked the parked process, when process discovery failed throughout, and when discovery failed only after preview. The control retained the parked tree when it was the only process. A separate empty checkout was pruned as expected.

## Check local ownership before a remote change

A refused result can still leave the previous holder displaced if the first fresh liveness check follows publication. In disposable tests a resumed owner, lost coverage and a busy local claim lock each required preserving the original remote ref. Hold the local claim lock, refresh both documents and session coverage, then compare the remote ref during the push. Check again before updating the local mirror. On an uncertain outcome preserve evidence for reconciliation. See the [2.78.0 checks](../research/phase-2d/2026-12-11-release-2.78.0.md).
