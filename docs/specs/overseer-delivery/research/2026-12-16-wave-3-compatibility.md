---
date: 2026-12-16
wave: 3
lens: implementation
slug: compatibility
brief: product-brief.md
---

# Phase 1 · Start the directory overseer on an existing checkout

Ship this correction independently. Replanning and readiness follow as phases 2 and 3. Preserve the normal entry and workflow of both hosts. Code references below start at `skills/spec/tools/`.

## Verified through the installed entry

The parallel case from `tests/crew-overseer-command.git.test.ts:1–4` and `tests/crew-ordinary-git.ts:20–97` ran five times against 2.93.4. Each trial had its own temporary home, real local Git origin, simulated Codex transport, fake GitHub and a trap for Claude invocation. The only variation was the initial contents of the test repository's `.git/spec-board/`. This was an investigation with four expected reproductions of the defect.

| One change from the clean fixture | First failing step | New run persisted | Assignment |
|---|---|---|---|
| None | None | Yes | Two distinct simulated workers |
| `crew/pages/old.html` | Initial lookup, unverified crew state | No | None |
| `crew/boot-2026-10-21.md` | Initial lookup, unreadable crew state | No | None |
| Valid ordinary Claude claim on another spec | First tick, machine participation unverified | Yes | Neither worker admitted |
| Unrelated run with one prior Claude launch | First tick, machine participation unverified | Yes | Neither worker admitted |

The Claude trap stayed untouched. No live assignment, Claude process launch, CRM write or production change occurred. Starting a run alone would give a false positive on the last two cases.

## What to subtract

1. **Remove the full machine scan from worker lookup.** The native controller needs validated, checkout-bound Codex handles from reservation documents. Keep repository, path, document and ownership validation. Use the existing run-name rules for operations that actually read runs. Leave unrelated files alone without adding exceptions by filename.
2. **Stop treating a claim as a request to count another host's workers.** A valid claim on an unrelated task must not stall the whole machine. Keep claim checks for writer compatibility, the actual task and its worktree. Recheck the current owner for an affected take or takeover. Incomplete visibility cannot make a foreign owner stale. Keep stricter checks where required for recovery.
3. **Separate launch history from slot accounting.** Keep the original rows for ownership, duplicate prevention and close-out. Reconcile legacy jobs at the existing enrollment boundary. After verified reconciliation, stop demanding a live roster match for every historical line on every new assignment. Keep the existing shared lock, current reservations, real execution occupancy and uncertain sends. Do not build a second scheduler or delete old runs.

## What subtraction alone cannot establish

The active and blocked execution limit is six across participating hosts. The [capacity decision](../../codex-runtime-support/ledger/decision-execution-capacity.md), [compatible writers decision](../../codex-runtime-support/ledger/decision-compatible-writers.md) and [shared admission contract](../../codex-runtime-support/technical.md#shared-worker-admission) require verified reconciliation or drain of legacy activity. Use the existing migration verification point in `crew/machine-index.ts:113–123`. Distinguish first use from a missing or inconsistent previously recorded index.

**Resolve this first in implementation.** Establish which old assignments could still occupy slots using supported evidence from the owning host or a verified transition from the older launcher. An old timestamp, missing process, missing reservation or empty Codex roster cannot release an unknown job. Among 38 recorded CRM launches, local job files were missing for 31 and one retained record was marked blocked. These undocumented files are diagnostic clues only. A separate process snapshot found a live unrelated Claude claim. No evidence supported clearing all claims or declaring the whole machine idle.

Today Codex sees owned handles and may not call Claude for discovery (`runtime/codex/native-crew.ts:113–132`, `../native-entry.md:102–106`). Claude's own roster reader validates job state (`sessions/capacity-roster.ts:10–38`). The ordinary path has no proven cross-host legacy inventory. Even the current direct background launch path in `commands/launch.ts:37–58` can run without a crew reservation. Verify the evidence covers these jobs before depending on reservations alone. If capacity truly cannot be established, identify the specific unresolved work and preserve it. A better refusal alone does not complete phase 1.

## Acceptance through the original workflow

- Extend the ordinary fixture above with existing documents, an unrelated live claim and reconciled historical runs, starting without a prebuilt machine index. Check one assignment per eligible target and first worker pickup and claim. Confirm unrelated files, claims, run history and worktrees stay intact. A repeat may never duplicate a send.
- Exercise both hosts concurrently with recorded transports, including a same-target conflict, an invisible holder and a contested sixth slot. Preserve the established Claude launch, handoff and close-out behavior. Reuse `tests/crew-host.test.ts:45–82` and `tests/crew-shared-admission.test.ts:99–143,174–202`. The first currently clears the Codex row before Claude starts. The second supplies enrollment and inventory. Neither proves cold mixed use.
- Retain refusal for malformed or unsafe operational records, missing participation evidence and uncertain dispatch. Check that the held work is unchanged. Keep a blocked execution counted, avoid double counting a job and its receipt, and keep babysitters on their own limit.
- Confirm the installed version from CRM's main checkout with the original named request when launch is authorized. Verify that the first eligible worker receives the correct assignment once and takes its claim. No manual cleanup, separate bootstrap command, invocation of Claude by Codex or parallel replacement crew. Keep fixture results and live acceptance distinct.
