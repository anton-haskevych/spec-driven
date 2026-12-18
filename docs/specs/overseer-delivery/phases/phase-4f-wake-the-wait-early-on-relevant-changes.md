---
needs: [4e]
pr: C
---

# Phase 4f · Deferred event-assisted wakeups

**Deferred by Anton on December 17, 2026.** This is a retained option, outside the active plan, implementation queue and release gates. The board preserves 4f in history. [4e](phase-4e-detect-blockers-and-verify-completion-by-polling.md) owns the single wait, local and remote polling, recovery and quiet operation. Only event-assisted wakeups are deferred.

**Revisit when** a real case shows that reliable polling still misses a useful response window or costs too much when idle, and an earlier signal would improve the outcome. Record that case and compare it with the simpler polling path before reopening scope. Do not delay other work to gather evidence.

## Retained proposal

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

## If revisited

Keep [4e](phase-4e-detect-blockers-and-verify-completion-by-polling.md)'s polling decisions as the reference. Maintain one wait per active overseer. Subscribe where supported and immediately sample. Use a 20-second worker and local-state interval and a 60-second remote check by default. Preserve explicit overrides and the longer heartbeat. A hint advances a read without postponing the next scheduled check.

Coalesce notifications during reads, schedule a follow-up for changes arriving mid-read and close subscriptions on exit. Inspect only watched workers during quiet Codex polls. On Claude use one validated roster and retain the waiting reason. Keep full verification before ownership, scheduling or completion decisions. Preserve the host-specific wait instructions in `skills/spec/oversee-crew.md` and `skills/spec/native-entry.md`.

Replay the same transitions with hints enabled, dropped, duplicated, reordered and disconnected. Check decision parity, bounded retries and no duplicate action. Count idle reads, CLI processes and model wakeups separately. Verify a Codex wait never invokes Claude. Machine fairness and restarting a dead controller remain outside this work.

Use the [Phase 4 contract](../technical.md#one-active-wait) and [approved design](phase-4-parallel-worker-startup.md). Group C keeps the existing lane and handoff rules.

## Disposition

Original task 4.7 combined polling and events. The polling portion kept its ID and moved to 4e. This file retains the event design, tests and rejected trade-offs for a future planning decision. The retirement records a scope change. No implementation or approval is implied.
