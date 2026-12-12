# In-flight state

**Session ended** 2026-12-11
**Active phase** 2e — Preserve the original writer during replay

## Where things stand

Claude session registration and end now check identity and machine. The outbox and task completion carry the original actor when known. Legacy queue records with consistent bare IDs still replay. Conflicting ownership stays pending. See the [2.75.0 checks](../research/phase-6/2026-12-11-release-2.75.0.md).

The [2.76.0 checks](../research/phase-6/2026-12-11-release-2.76.0.md) cover stale edits, unknown queue entries, incomplete plans and newer session records. An interrupted unjoin can leave exported files with the board banner. Preserve it until the record change is confirmed.

## Pick up from here

Finish 2d before connecting shared writers. Check all record operations, plan state and cross-host publication against installed hosts. Older clients can ignore the extra identity fields.

## Private installed trial

See [installed handoffs](../research/phase-2f/2026-12-11-installed-handoffs.md). The joined note round trip verified each original actor. Repeat after replay and attribution changes. Exercise interrupted sends, newer records and other operations on the same candidate before enabling writes.

## December 12 · [Installed results](../research/phase-2f/2026-12-12-joined-pickup.md)

An installed join and task edit reached Claude. Verify session end by the original caller, offline replay and conflict recovery on the combined build.
