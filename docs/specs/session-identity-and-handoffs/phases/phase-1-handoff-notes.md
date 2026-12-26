---
---

# Phase 1 · Hand off safely from Codex

**Goal:** Restore normal joined handoffs and protect the note a successor leaves. This is the entire first PR.

**Outcome:** Codex can leave, update and clear a note without erasing a successor’s work. Moderate effort. A delayed retry could erase another person's work.

**Files to touch** under `skills/spec/tools/` unless noted

- plan/record-writer.ts, plan/record-send.ts, plan/plan-intents.ts, plan/ops/phase-state.ts and plan/ops/change.ts
- record/save-change.ts, record/next-group.ts, record/sending-turn.ts and required compatibility checks in hub/schema.ts, hub/open.ts and hub/change.ts
- tests/note-attribution.test.ts, tests/record-write-safety.test.ts, tests/hub-note-writer.test.ts and tests/codex-packaged-entry.git.test.ts

## Implementation guidance

Start with [the note failure](../research/2026-12-25-wave-1-session-boundaries.md#handoff-and-delayed-writes) and [the compatibility probes](../research/2026-12-25-wave-2-recovery.md#old-senders-and-new-notes). Reproduce both refusals through `phaseCommand` with `joinedCheckout`, `phaseDeps` and a Codex thread UUID. Compare the final board and queue as well as the command line.

Use the verified actor for attribution. Apply [the note comparison](../technical.md#compare-what-was-read) to updates and clears. Race a clear at .100 seconds against another machine's replacement at .900 using `racerBeforeNextPush`. The replacement and its author must survive. Cover identical text by another author, an unrelated task change, disconnected edits and a lost reply. Keep file-backed questions intact.

Ship the local compatibility protection in this PR. In a disposable hub pause an older sender at the transition. Prove it cannot discard a note, let later work overtake it or strand a closing. Cover restart with no tip change, interrupted activation and no-op reads. Keep the public phase shape unchanged.

The packaged entry test switches the board off. Add a joined case with a disposable home and local origin. Run `bun test ./skills/spec/tools/tests/codex-packaged-entry.git.test.ts` once. Exercise empty clear, write, update, successor read, clear twice and normal finish. Check claims and saved state. Preserve the file case.

## Deliverables

The tasks are on the board: `phase tick <spec> <phase> <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Cut A from main. Use a supported worker that can complete handoff on the current installation. Keep general tick changes, discovery and takeover policy outside A.

## Release follow-through

For a one-spec crew, select `--ship-alone A` at first start. Confirm phase 1 is the only member of PR A and targets main. Merge and release require their own authority.

After merge, the release owner follows [1a](phase-1a-installed-recovery.md). Verify the authorized installed release and normal Codex handoff recovery with the original worker. **Only after both checks pass and deployment is confirmed**, record `phase deployed session-identity-and-handoffs 1` through the installed entry and read back the deployment date. Leave phase 1 unmarked if either check is unresolved. The downstream owner waits only on deployment of `session-identity-and-handoffs#1`.
