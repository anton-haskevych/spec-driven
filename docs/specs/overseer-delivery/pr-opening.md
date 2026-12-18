# Opening a PR

## Spec state

- A · Phase 1 shipped in [#91](https://github.com/anton-haskevych/spec-driven/pull/91) at `49438a99` (2.93.6). The original CRM run started. Inventory failed before claim. Group C owns the recovery.
- B · Phase 2 shipped separately in [#92](https://github.com/anton-haskevych/spec-driven/pull/92) at `6a69bda7` (2.94.0). Phase 3 can proceed alongside C when B is free. Preserve its existing branch and bring in released main through normal lane preparation.
- C · [4a → 4b → 4e → 4c → 4d](phases/phase-4-parallel-worker-startup.md#group-c-implementation) is the preferred order. The original Phase 4 design gate is complete. [4f](phases/phase-4f-wake-the-wait-early-on-relevant-changes.md) is deferred. Its event work has no shipping requirement.
- A ships alone. Preserve the existing spec branch, group B and C merge-back rules, final delivery and review hold. No new deployment or merge authority.

## Pre-PR checks

**December 18, 2026, combined lane at `5a9baa19`.** Waiting for remaining validation was waived for controller handoff. Bun 1.4.4 passed `bun check`, 5,125 fast tests and 177 focused Git tests. The full `bun test` was interrupted on request (SIGINT, exit 130) after 1,179 passes and no reported failures. The full gate remains incomplete. Local log `/tmp/overseer-4d.xYvPCD/pre-pr.log` has SHA-256 `12a0ceaaeeb726afd62c55a9823fb9b053b7e4f44dff6aedfa561fdd6bea1012`.

The [4d replay](research/phase-4d/2026-12-17-4.5-replay.md) covers both claim orders, an unrelated worker and queued changes. Disposable checks also exercised read-only preview, capacity races, recovery before claim, same-turn steering, unloaded handoff, polling and incomplete delivery. All hosts were simulated. No live CRM or release checks ran.

- [ ] gate: pre-pr
- [ ] B · Compare the preview with ordinary selection on identical inputs on both hosts. Exercise saved priorities, ties, independent lanes, held work, incomplete evidence, approval waits and a release cycle. Verify no changes from a preview. Preserve checked revision, recovery and no-preference behavior.
- [ ] C · In disposable projects overlap ordinary worker starts in both orders on both hosts. Verify both claims, no duplicate send, independent execution, same-target and same-checkout exclusion, the contested sixth slot and ambiguous delivery. Preserve unrelated jobs and late owners.
- [ ] C · Replay the [three incidents](research/phase-4/2026-12-17-worker-brief-and-recovery.md#what-stopped-the-next-worker) through the installed workflow. Check clean pre-claim retry, same-turn correction, unloaded completion without archival, preserved dirty work, changed identity, lost reply and restart during cleanup. Verify one eligible successor, publication and release separately.
- [ ] C · Verify polling at entry, during quiet work and after restart. Include a remote-only answer, repeated hold, failed observation and recovery, a queued final task, a missing phase and unresolved PR delivery. Only a complete published control can finish.
- [ ] C · Compare relevant context, subsequent reads, claim decisions and actual model actions against the [startup trace](research/phase-4/2026-12-17-startup-and-feedback-recon.md#worker-costs). Preserve complete required inputs, project gate order, CI hooks, review, handoff and both host paths. No extra routine recovery tools or prompts.
- [ ] Report what was exercised, unresolved limits and any live result separately. Use the existing checks. No event comparison, token target or waiting period.

**After release, under the original runs' authority only.** Recheck installed versions and current ownership. Confirm one inventory pickup or the specific hold. If already started, preserve that worker. Verify hosting continues from saved progress and the plugin's Phase 2 handoff can free its lane without touching another assignment. Do not replay an AWS rehearsal, spend money, publish listings, change routing or deploy anything. Keep live results separate from the disposable release checks.
