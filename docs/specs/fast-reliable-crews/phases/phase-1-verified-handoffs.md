---
---

# Phase 1 — Decide handoffs from verified work

**Goal:** Finished work can move on even when its report is missing, reworded or marked final twice.

**Outcome:** Finished work can move on even when its report is missing, reworded or marked final twice. Medium effort and high risk if incomplete work is mistaken for success.

**Files to touch:**
- `skills/spec/tools/runtime/codex/worker-observe.ts`
- `skills/spec/tools/runtime/codex/native-crew.ts`
- `skills/spec/tools/runtime/codex/ordinary-history.ts`
- `skills/spec/tools/runtime/codex/worker-activity.ts`
- `skills/spec/tools/crew/worker-progress.ts`
- `skills/spec/tools/crew/close-out.ts`
- `skills/spec/tools/crew/close-out-run.ts`
- `skills/spec/tools/crew/crew-line.ts`
- `skills/spec/tools/crew/lane-close-out.ts`
- `skills/spec/tools/crew/tick-step.ts`
- `skills/spec/tools/crew/retirement.ts`
- `skills/spec/tools/crew/pickup.ts`
- `skills/spec/tools/crew/pickup-evidence.ts`
- `skills/spec/tools/commands/claim.ts`
- `skills/spec/tools/tests/crew-joined-socket.ts`
- `skills/spec/tools/tests/crew-ordinary-git.ts`
- `skills/spec/tools/tests/crew-check.git.test.ts`
- `skills/spec/tools/tests/crew-tick-step.test.ts`
- `skills/spec/tools/tests/crew-recovery.test.ts`
- `skills/spec/tools/tests/codex-worker-observe.test.ts`
- `skills/spec/execute.md`
- `skills/spec/handoff.md`

## Implementation guidance

Use the [decision matrix](../research/2026-12-18-worker-evidence.md). Decouple completed turns from `root.report` in the existing socket fixture. Remove ordinary report gating in both observation and final confirmation. A controller may have no summary. Compare current identity and actual evidence on re-read. Keep reviewer, helper-result and explicit-answer protocols distinct.

Use [the handoff contract](../technical.md#ordinary-handoff) for both hosts. Keep a later active turn and foreign work protected. A message can surface an unresolved decision. Neither extra commentary nor a missing line proves a hold. Record pickup outcomes inside the verified worker path before allowing automatic recovery. Cover both a pre-effect refusal and an unchanged-looking take/release.

The deliverable ends at an exact retained claim. The separate successor path handles that case. Use the existing ordinary Git fixture and Claude checks, including a negative case with the same text but missing publication.

Read the [brief](../product-brief.md), [incident evidence](../research/2026-12-18-wave-1-crew-evidence.md) and [fixture map](../research/2026-12-18-craft-reuse.md). Use the current code and the [technical contract](../technical.md) to verify the relevant behavior. Work one board task at a time with a failing case, the smallest change and the project’s per-commit checks.

## Deliverables

The tasks are on the board: `phase tick fast-reliable-crews 1 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Preserve existing board questions and the operator's original restrictions. An unpushed branch or a required failed gate is actionable. Give the reason once. Never change the worker's wording just to turn a red test green.
