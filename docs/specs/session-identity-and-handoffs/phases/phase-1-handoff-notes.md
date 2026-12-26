---
---

# Phase 1 · Hand off safely from Codex

**Goal:** Restore normal joined handoffs and protect the note a successor leaves. This is the entire first PR.

**Outcome:** Codex can leave, update and clear a note without erasing a successor’s work. Moderate effort. A delayed retry could erase another person's work.

**Files to touch** under `skills/spec/tools/` unless noted

- plan/record-writer.ts, plan/record-send.ts, plan/plan-intents.ts, plan/ops/phase-state.ts and plan/ops/change.ts
- record/save-change.ts, record/next-group.ts, record/sending-turn.ts and required compatibility checks in hub/schema.ts, hub/open.ts and hub/change.ts
- record/unsent.ts, sync/send.ts, sync/wait-for-turn.ts, commands/record.ts, plan/phase-writer.ts, context pack notices, and skills/spec/handoff.md with references/tools/plans.md at the repository root
- record/changes-here.ts, record/with-unsent.ts, record/git-history.ts, old-files/landed.ts and old-files/claims-and-changes.ts
- crew/actions/deliver-cloud.ts, crew/actions/carry-cloud.ts, commands/crew/cloud-board.ts and commands/crew/cloud-ports.ts
- tests/note-attribution.test.ts, tests/record-write-safety.test.ts, tests/hub-note-writer.test.ts (new) and tests/codex-packaged-entry.git.test.ts

## Implementation guidance

Start with [the note failure](../research/2026-12-25-wave-1-session-boundaries.md#handoff-and-delayed-writes) and [the compatibility probes](../research/2026-12-25-wave-2-recovery.md#old-senders-and-new-notes). Reproduce both refusals through `phaseCommand` with `joinedCheckout`, `phaseDeps` and a Codex thread UUID. Compare the final board and queue as well as the command line.

Use the verified actor for attribution. Apply [the note comparison](../technical.md#compare-what-was-read) to updates and clears. Race a clear at .100 seconds against another machine's replacement at .900 using `racerBeforeNextPush`. The replacement and its author must survive. Cover identical text by another author, an unrelated task change, disconnected edits and a lost reply. Keep file-backed questions intact.

For 1.2, distinguish retry from starting a new command after a missing reply. Reconcile first. Check a repeated offline clear still reports pending delivery. Race a long offline update against a successor, close the author and restart. Recover the full change beyond the 160-character notice through record status and correct it once. Confirm the successor's note remains visible until an intentional update.

Use the existing fakes to cover an offline draft against absence followed by a successor write and clear. Contrast a legitimate queued clear then update. Exercise a replacement between cloud composition and save and again across two carry ticks. Check the surviving note, retained branch references and actual outcome. Coordinate edits to the clean-boundary paragraph with workflow-context. Its phase 2 launch work does not own this paragraph.

For 1.3, compare a proven old clear with a never-landed clear followed by a replacement. Only the latter needs recovery. Read the retained original immediately as a successor after notice consumption and after hub replacement. See [conflicting or uncertain delivery](../technical.md#conflicting-or-uncertain-delivery).

Ship the local compatibility protection in this PR. In a disposable hub pause an older sender at the transition. Prove it cannot discard a note, let later work overtake it or strand a closing. Cover a second project's pending close, restart with no tip change, interrupted activation, surviving incompatible rows after metadata loss and no-op reads. Keep the public phase shape unchanged.

The packaged entry test switches the board off. Add a joined case with a disposable home, explicit isolated `SPEC_HUB` and local origin. Run `bun test ./skills/spec/tools/tests/codex-packaged-entry.git.test.ts` once. Exercise empty clear, write, update, successor read, clear twice and normal finish. Preserve the file case. Tests suppress detached senders. Drive the real sender under test control as in `tests/sender.git.test.ts`. Inspect origin's phase, author, marker count and claim alongside the queue after disconnect and lost acknowledgment. A shared local view alone can pass before delivery.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Cut A from main. Use a supported worker that can complete handoff on the current installation. Keep general tick changes, discovery and takeover policy outside A.

## Release follow-through

For a one-spec crew, select `--ship-alone A` at first start. Confirm phase 1 is the only member of PR A and targets main. Merge and release require their own authority.

After merge, the release owner follows [1a](phase-1a-installed-recovery.md). Verify the authorized installed release and normal Codex handoff recovery with the original worker. **Only after both checks pass and deployment is confirmed**, record `phase deployed session-identity-and-handoffs 1` through the installed entry and read back the deployment date. Leave phase 1 unmarked if either check is unresolved. The downstream owner waits only on deployment of `session-identity-and-handoffs#1`.
