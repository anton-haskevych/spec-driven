---
needs: [4e]
pr: C
---

# Phase 4f · Wake the wait early on relevant changes

**Goal:** Reduce idle monitoring cost and detection latency while keeping polling reliable on its own.

**Outcome:** An event can bring a check forward. One targeted wait maintains the same decisions and polling deadlines when events are missing, duplicated or reordered.

**Files to touch:** Start under `skills/spec/tools/`.

- `commands/crew/wait.ts`
- `crew/roster.ts`
- `runtime/crew-host.ts`
- `runtime/codex/native-crew.ts`
- `runtime/codex/ordinary-crew.ts`
- `runtime/claude/crew.ts`
- `sessions/capacity-roster.ts`
- `pr/babysit/poll.ts`

## Implementation guidance

Keep [4e](phase-4e-detect-blockers-and-verify-completion-by-polling.md)'s polling decisions as the reference. Maintain one wait per active overseer. Subscribe where supported and immediately sample. Use a 20-second worker and local-state interval and a 60-second remote check by default. Preserve explicit overrides and the longer heartbeat. A hint advances a read without postponing the next scheduled check.

Coalesce notifications during reads, schedule a follow-up for changes arriving mid-read and close subscriptions on exit. Inspect only watched workers during quiet Codex polls. On Claude use one validated roster and retain the waiting reason. Keep full verification before ownership, scheduling or completion decisions. Preserve the host-specific wait instructions in `skills/spec/oversee-crew.md` and `skills/spec/native-entry.md`.

Replay the same transitions with hints enabled, dropped, duplicated, reordered and disconnected. Check decision parity, bounded retries and no duplicate action. Count idle reads, CLI processes and model wakeups separately. Verify a Codex wait never invokes Claude. Machine fairness and restarting a dead controller remain outside this work.

Use the [Phase 4 contract](../technical.md#one-active-wait) and [approved design](phase-4-parallel-worker-startup.md). Group C keeps the existing lane and handoff rules.

## Deliverables

The board holds task `4.7` in phase `4f`. Record it through `phase tick overseer-delivery 4f 4.7` after verifying the work.
