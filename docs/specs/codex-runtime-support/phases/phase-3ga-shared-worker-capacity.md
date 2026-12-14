---
needs: [3b]
pr: V
---

# Phase 3ga — Shared worker capacity

**Goal:** Make both crew launch paths reserve execution slots under the same machine lock.

**Outcome:** Both hosts reserve from one six-worker limit across participating repositories, even after a restart.

**Files to touch:**
- `tools/crew/{managed-run-capacity,reservations,worker-authority}.ts`, `tools/commands/crew/launch-session.ts`, `tools/runtime/codex/crew-registry*.ts` and their callers and tests.

## Implementation guidance

Start from [the execution capacity decision](../ledger/decision-execution-capacity.md) and the [shared admission contract](../technical.md#shared-worker-admission). Reuse 3b's accounting and the existing locks. Register participating Git common directories before the first reservation. Keep reservation state in its existing repository. No second scheduler, duplicated worker database or reliance on a scan of visible sessions.

Verify a quiet repository, a moved or missing repository, a legacy worker in both sources, a lost reply and concurrent starts across projects. Enrollment of another repository must refresh counts without changing an existing worker's identity. Count execution assignments only. Never release on uncertainty or launch a host to prove it absent.

Deliver a usable reservation path for the existing entry points and the installed registry. Phase 3g consumes that result for a fresh joined start. Broader concurrent scheduling remains in 3i. Lane W can work on decisions independently.

Follow the [one-session worker contract](../design.md#one-session-worker-contract). The phase owner wires the real callers, registers the tests and verifies the combined result before handoff. Leave unavailable [installed checks](../pr-opening.md#installed-acceptance-by-group) pending.

## Deliverables

- [x] Enroll repositories and sources before reservation. Route managed execute, manual crew launch and relaunch through the same atomic admission path. At five occupied slots, racing launches in different repositories yield exactly one additional worker.
- [x] Reconcile existing reservations and legacy jobs without double counting. Verify restart, uncertain sends, membership changes and missing participants through the registry, status and admission callers.

## Phase-local notes

[Private caller evidence and remaining installed checks](../research/phase-3ga/2026-12-12-admission-results.md). Use the verified machine binding for the 3g start.

## December 13 corrective work

For the private installed one-spec request, use [the installer census and admission caller](../research/phase-3ga/2026-12-13-installed-results.md). Independent execution assignments may be absent from the configured daemon. Retain the machine lock and evidence from all repositories. The [handoff](../in-flight/phase-3ga.md) separates this correction from installed acceptance.
