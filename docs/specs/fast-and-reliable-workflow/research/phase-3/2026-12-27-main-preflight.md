# Phase 3 preflight, 2026-12-27

## Findings that change the plan

The file list misses publish/named-save.ts:61 and publish/resolve-docs.ts:119. Coordination only in save.ts misses both. Doing it in plan/lane-delivery.ts:34 misses crew/deliver-lane.ts:51. The shared boundary is publish/publish.ts:28. The other issue is the stale base passed from publish/save.ts:50 to snapshot at line 74.

## Design review

Keep Git and waiting outside hub transactions (hub/change.ts:40 and tests/runtime-boundaries.test.ts:159). Destination ownership controls composition and conditional publication. Branch progress still owns evidence, and the folder turn protects moving a checkout. A lease does not replace an expected tip. Under core/land-on-ref.ts:62 the record and main share retries, so the main adapter owns reconciliation and returns a retry only on proven races. Keep command formatting outside this decision. The finish controller needs a structured stop and must preserve confirmed partial results (close/finish.ts:34).

## Amendments

1. Take the normalized destination turn before reserving a main sender. Release on exceptions, validate ownership before a push and fence progress inside its transaction. Keep feature-only pushes and checkout catch-up independent. Pin again for a feature snapshot after taking the turn.
2. Classify replies by the requested ref, including explicit server races and policy failures. Reconcile the exact attempted commit after ambiguity. Retain hooks where currently used.
3. Let finish perform follow-up only for outstanding work after a successful recovery. In tests/close-finish.test.ts:84 the fake bypasses step logging on refusal. Count calls inside the refusing branch and assert the phase stays held.
4. Exercise field planning during a paused send. An asynchronous planner at commands/join-tidy.ts:29 must be able to resume while other field writers wait. Check ownership loss separately.

## Defaults applied

Use the existing process lease and the hook time budget. Keep the synchronous document entry and allow asynchronous field waits. Keep all new logic in shared tools.

## Forks for you

None.
