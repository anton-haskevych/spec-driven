---
needs: [4b]
pr: C
---

# Phase 4e · Detect actionable changes with one reliable wait

**Goal:** Let a single cheap wait notice a real change, including one that happened before it started. Keep routine progress out of the model's conversation.

**Outcome:** The overseer sees a blocker once, even if it predates the wait. Ordinary progress stays quiet and incomplete evidence cannot end a run.

**Files to touch:** Start under `skills/spec/tools/`.

- `commands/crew/wait.ts`
- `crew/roster.ts`
- `commands/crew/tick.ts`
- `commands/crew/tick-ports.ts`
- `crew/close-out.ts`
- `close/board.ts`
- `plan/state-source.ts`
- `tests/crew-wait.test.ts`
- `runtime/crew-host.ts`, `runtime/codex/{native-crew,ordinary-crew}.ts` and `runtime/claude/crew.ts`
- `sessions/capacity-roster.ts`, `pr/babysit/poll.ts` and `tests/crew-roster.test.ts`

## Implementation guidance

Use [4b](phase-4b-recover-a-worker-stopped-before-claiming.md)'s distinction between a terminal worker, a recoverable stop, a published handoff and a real hold. Keep one [polling wait](../implementation-reference.md#one-active-wait) per active overseer. Move the former 4f polling responsibilities here. Exclude events and subscriptions.

- Sample at entry and restart. Compare the actual state with the last action handled by tick. An existing blocker matters now. An unchanged hold must not wake every new wait. A changed reason, new approval, recoverable worker or observation failure matters again.
- Use the normal 20-second local and 60-second remote intervals, explicit overrides and the longer heartbeat. Reuse the entry observation and watch only relevant workers during quiet waits. Bundle reads on the same project. Never count a failed read as a successful sample or a missing worker.
- Include local notes, claims, tasks, questions and answers, reservations, the outbox and remote-only changes. A task tick may leave the plan version unchanged. Do not write the board or consume change notices in wait. Keep the actual decision in tick.
- Confirm the declared phase set, authoritative publication, pending transfers, questions, PR delivery and required handoffs before ending a run. A queued final tick or a missing phase stays open. Reuse existing completion checks across the two hosts.

Extend the existing fake-clock cases. Cover already blocked, change between tick and wait, remote-only answer while working, repeated terminal status, outage and recovery, restart, ordinary long tests and clean published completion. Contrast the [false-finish cases](../research/phase-4/2026-12-17-startup-and-feedback-recon.md#monitoring-and-completion). Count actual reads and model wakes in those cases. Avoid a new monitoring service or mandatory measurement period.

## Deliverables

Task `4.6` covers detection and completion. Task `4.7` covers one targeted wait and its cadence. Both live under phase `4e`. The [deferred event proposal](phase-4f-wake-the-wait-early-on-relevant-changes.md) has no release check.
