# In-flight state

**Session ended** 2026-12-11
**Active phase** 2e — Preserve the original writer during replay

## Where things stand

Claude session registration and end now check identity and machine. The outbox and task completion carry the original actor when known. Legacy queue records with consistent bare IDs still replay. Conflicting ownership stays pending. See the [2.75.0 checks](../research/phase-6/2026-12-11-release-2.75.0.md).

The [2.76.0 checks](../research/phase-6/2026-12-11-release-2.76.0.md) cover stale edits, unknown queue entries, incomplete plans and newer session records. An interrupted unjoin can leave exported files with the board banner. Preserve it until the record change is confirmed.

## Pick up from here

Phase 2d is complete. [Both installed editors](../research/phase-2e/2026-12-12-two-host-edits.md) changed the same plan. Verify the remaining operations and conflict handling, then repeat the combined scenario on the intended release. Keep public shared editing off.

## Private installed trial

See [installed handoffs](../research/phase-2f/2026-12-11-installed-handoffs.md). The joined note round trip verified each original actor. Repeat after replay and attribution changes. Exercise interrupted sends, newer records and other operations on the same candidate before enabling writes.

## December 12 · [Installed results](../research/phase-2f/2026-12-12-joined-pickup.md)

An installed join and task edit reached Claude. Verify session end by the original caller, offline replay and conflict recovery on the combined build.

## Claude join, edit and focus from the same checkout

A controlled installation at `e62d119c` used an actual Claude SDK process, private test driver and independent confirmations. Claude joined the file plan, renamed one task and added focus without pulling. A fresh Codex process observed the live second version and the new focus from an independent clone at the original commit. Both local checkouts stayed clean. The disposable origin recorded only the banner on main and three board operations. The session stamp matched the Claude sender.

The SDK path differs from a normal interactive Claude request. On fresh private commit `6329e4c5`, the same Claude process also ended its registration after an independent Codex read. The only deletion was its own registration. Plan v2 and the focus change survived. The earlier trial lacked the proof needed to end safely and remains isolated. Confirm a Codex edit and a Claude read on the same build before activation.
