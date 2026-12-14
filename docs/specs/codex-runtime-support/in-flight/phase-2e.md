# In-flight state

## 2026-12-12 · Rank 1 of 36 · Private implementation verified

INT1 fast-forwarded to `2316eec34c3a9d59de1e766ab75c1a285113034d` from `032416c5306d688ceab7b56c54ea761f914878d6`. Merge `39ff5b7ae2d15af5279df206893bcfc1aad1d6b7` preserves that first parent and phase 3.

All 12 focused tests passed. INT1 repeated the [standalone Git proof](../research/phase-2e/2026-12-12-joined-edit-proof.md) on the combined source. Two synthetic Codex sessions shared a checkout and Git author. Both saw the worker’s approved edit at v2. Stale edits failed and ending the worker preserved the overseer’s registration. Typecheck and all 4,413 fast tests passed.

- **Test registration pending.** The serialized test owner still needs to register the standalone proof in the shared Git suite.
- **Installed acceptance pending.** Verify approval, attribution and caller-only removal on the combined build with both authorized hosts.
- **Group O pending.** The remaining board operations, [group checks](../pr-opening.md#installed-acceptance-by-group) and full pre-PR gate remain open. Shared edits stay disabled.

## Earlier handoff · Historical scope

**Session ended** 2026-12-11
**Active phase** 2e — Preserve the original writer during replay

## Where things stand

Claude session registration and end now check identity and machine. The outbox and task completion carry the original actor when known. Legacy queue records with consistent bare IDs still replay. Conflicting ownership stays pending. See the [2.75.0 checks](../research/phase-6/2026-12-11-release-2.75.0.md).

The [2.76.0 checks](../research/phase-6/2026-12-11-release-2.76.0.md) cover stale edits, unknown queue entries, incomplete plans and newer session records. An interrupted unjoin can leave exported files with the board banner. Preserve it until the record change is confirmed.

## Earlier pickup instructions

Phase 2d is complete. [Both installed editors](../research/phase-2e/2026-12-12-two-host-edits.md) changed the same plan. Recover the [single attributed edit](../phases/phase-2e-board-writes.md). Follow [the worker contract](../design.md#one-session-worker-contract) and hand back after this outcome. The broader cases below belong to 2g–2i, 2p and group O acceptance.

## Private installed trial

See [installed handoffs](../research/phase-2f/2026-12-11-installed-handoffs.md). The joined note round trip verified each original actor. Repeat after replay and attribution changes. Exercise interrupted sends, newer records and other operations on the same candidate before enabling writes.

## December 12 · [Installed results](../research/phase-2f/2026-12-12-joined-pickup.md)

An installed join and task edit reached Claude. Verify session end by the original caller, offline replay and conflict recovery on the combined build.

## Claude join, edit and focus from the same checkout

A controlled installation at `e62d119c` used an actual Claude SDK process, private test driver and independent confirmations. Claude joined the file plan, renamed one task and added focus without pulling. A fresh Codex process observed the live second version and the new focus from an independent clone at the original commit. Both local checkouts stayed clean. The disposable origin recorded only the banner on main and three board operations. The session stamp matched the Claude sender.

The SDK path differs from a normal interactive Claude request. On fresh private commit `6329e4c5`, the same Claude process also ended its registration after an independent Codex read. The only deletion was its own registration. Plan v2 and the focus change survived. The earlier trial lacked the proof needed to end safely and remains isolated. Confirm a Codex edit and a Claude read on the same build before activation.

## Offline approval and competing changes

[Private installed tests](../research/phase-6/2026-12-12-installed-workflows.md#offline-focus-change) sent one queued focus change on approval. A competing edit survived a separate conflict decision. Check the updated conflict wording and test additional board actions on the combined build. Public shared editing remains disabled.

## Concurrent native clients

[Installed clients](../research/phase-2e/2026-12-12-concurrent-hosts.md) retained distinct claims, task editors, notes and releases on the same plan. A returning reader reported exactly one change. Stale session removal remained blocked in the regression test. Finish command coverage and verify the supported entry on the selected release before activation.

## Board compatibility and private field commands

[Compatibility and replay](../research/phase-2e/2026-12-12-replay-compatibility.md) passed on the integration checkout. The private field-command.ts entry now handles owner, ship, focus and spec-status changes. An immediate reply to the exact question is required. The disposable command test exercised all four, including clearing and restoring focus, with no edits to the local files or published main branch. Finish coverage of the remaining ordinary board commands before activating shared edits.

## Interrupted task updates

The private task recovery entry now checks whether the original actor's task update reached the board. It offers a separate approval to retry an absent update or clear an already accepted receipt. The published-descendant case verified one task against a separately pushed commit in disposable Git, preserving the actor, note and claim. Recheck this with real installed clients. The read-only page summary is under release testing. Do not treat the summary as current publication evidence.

## December 12 · Installed preview

[One installed author](../research/phase-2e/2026-12-12-installed-actions.md) added a source, opened and answered a question and checked off a joined task with the same claim. The handoff preview rejected answered history. Keep the old disposable project intact. The ordinary command inventory still includes batch task changes, standalone notes and field shortcuts.
