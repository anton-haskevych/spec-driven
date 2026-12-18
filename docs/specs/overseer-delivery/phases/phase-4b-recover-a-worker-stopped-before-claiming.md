---
needs: [4a]
pr: C
---

# Phase 4b · Recover failed starts and continue handed-off work

**Goal:** Let the next useful worker start without asking Anton to clean logs, recover a chat or interpret plugin internals.

**Outcome:** The crew can replace a failed start and continue a completed worker’s remaining tasks once, even after steering or unloading, without manual cleanup or mandatory archival.

**Files to touch:** Start under `skills/spec/tools/`.

- `crew/ordinary-picks.ts`
- `crew/background-admission.ts`
- `crew/close-out.ts`
- `crew/close-out-run.ts`
- `crew/tick-step.ts`
- `commands/crew/tick-close.ts`
- `runtime/codex/native-crew.ts`
- `runtime/claude/crew.ts`
- `runtime/codex/{worker-start-native,worker-observe,ordinary-crew}.ts`
- `crew/{lane-close-out,run-state,reservations}.ts`
- `commands/crew/tick.ts` and `tests/crew-ordinary-git.ts`

## Implementation guidance

Use [4a](phase-4a-start-independent-workers-together.md)'s assignment evidence. Match the run, launch and actual worker. Handle the following cases in [ordinary close-out](../implementation-reference.md#completion-and-recovery). Keep decisions in the existing tick. Leave completed Codex conversations alone.

1. **No pickup.** Reproduce CRM 1a. A known stop before a claim attempt owes no work handoff. Confirm the attempt ended, no writer or surviving work is at risk, and the checkout and relevant progress are unchanged. Retire it and schedule one fresh worker when eligible. For the old incident use the recorded turn and checkout. A clean tree alone also fits a successful claim followed by release.
2. **Handoff after steering.** Replay both CRM 8b workers. Preserve launch-time verification. An extra instruction in the assigned turn does not change identity. Verify a handoff with four follow-ups, a different actual worker, a changed turn and a conflicting target separately. Only the first permits routine continuation. Preserve all four completed tasks, resume partial 8b.3 and leave production approval closed to automation. Do not repeat the paid rehearsal.
3. **Unloaded after completion.** Exercise the plugin Phase 2 case and repeat the 8b case with terminal listing unavailable. Verify finished work and shutdown independently of chat archival. Distinguish an unloaded worker with a proven end from a live helper, a running terminal and a genuinely unknown outcome. Do not require the operator to reopen a session.
4. **Interrupted during work or recovery.** Keep unpublished commits, dirty files, checkpoints, questions and claims. Recover the same checkout from its last verified state when safe. Otherwise name exactly what is uncertain. Never create a second writer or infer success from missing history. Keep independent work eligible.

Interrupt between the confirmed outcome, reservation update, launch row update and replacement receipt. Restart and tick again. A stale cleanup cannot remove a newer assignment. No duplicate launch after a lost reply. Reuse the existing release and run records. Keep the evidence needed to explain a rare hold without asking the model to administer it.

Use [incident evidence](../research/phase-4/2026-12-17-worker-brief-and-recovery.md#what-stopped-the-next-worker) and disposable inputs first. Verify both hosts' ordinary paths. Leave live work to the [release procedure](../pr-opening.md).

## Deliverables

Task `4.3` belongs to 4b. Verify one replacement for a failed start and one continuation from a published handoff. A worker may finish while its phase remains open.
