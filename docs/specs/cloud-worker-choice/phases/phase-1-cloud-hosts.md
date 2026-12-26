---
cloud: false
---

# Phase 1 · One worker interface for both clouds

**Goal:** Build one host contract for the cloud and prove the smallest real Codex round trip before exposing a new destination.

**Outcome:** A disposable Codex worker demonstrates what the crew can rely on. It uses cloud time and a temporary branch. Normal crew launches stay unchanged.

**Files to touch:**

Relative to `skills/spec/tools/`.

- runtime/worker-host.ts, runtime/gated-send.ts, runtime/claude/cloud-host.ts, runtime/codex/cloud-host.ts (new), runtime/codex/cloud-turn.ts if needed
- commands/crew/worker-hosts.ts, crew/{host-traits,worker-ports,worker-liveness}.ts, runtime/liveness.ts, crew/rules/crews.ts
- crew/cloud-observer.ts, crew/cloud-brief.ts, crew/actions/launch.ts, commands/crew/known-limit.ts, ../cloud-worker.md
- tests/cloud-host.test.ts, tests/codex-cloud-host.test.ts (new), tests/cloud-observer.test.ts, tests/cloud-brief.test.ts, tests/crew-fake-deps.ts
- runtime/package/candidate.ts and repository knip.jsonc only for new assets or standalone entries

## Implementation guidance

Use [the host boundary](../technical.md#the-boundary) and [CLI evidence](../research/2026-12-25-wave-2-codex-turns-and-recovery.md). Run this phase locally because it needs the user's cloud client. Start from Claude's working behavior and write a shared contract test that each host runs. Register the fourth key and update the exhaustive consumers together. The normal picker still selects only its existing destinations. Use the registered implementation for the trial.

Before committing to a long-lived process, use one isolated Codex Cloud thread in a prepared environment for this plugin repository. Use only the trial's unique branch, a harmless change, one parked question and a numbered answer. Establish a known base, fetch the expected branch, push arrival and question, and verify the answer reaches that same thread and gets acknowledged. Confirm the final change can be carried locally. Exercise disconnect and a targeted interrupt on a disposable turn in the same thread. Record whether the remote turn continued, which credentials the provider supplied by capability only, and whether a session reference survives losing the client.

Record the redacted observations in phase research. Keep IDs or receipts needed for cleanup private. Remove only the trial's unchanged remote tip after preserving its evidence, end the trial, and independently check for leftover activity. If a push, permission or stop fails, record the exact boundary and hold dependent work that needs it. No live CRM phases or real crew claims. A failed test against the provider is a finding, never a reason to build a second scheduler.

## Deliverables

The tasks are on the board: `phase tick cloud-worker-choice 1 <task-id>` closes one, `phase task`, `phase add --task` and `phase move` change them.

## Phase-local notes

Use the existing simulator for the common lifecycle. A real provider trial is separate from the automated gate. Do not introduce a background service just to parse a stream.
