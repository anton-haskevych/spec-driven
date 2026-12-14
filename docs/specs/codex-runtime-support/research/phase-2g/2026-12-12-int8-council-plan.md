# Phase 2g code council · INT8 · 2026-12-12

Scope covers the private file-plan round trip across approvals and interrupted board writes.

- history_review owns durable data, partial writes and reversibility.
- layers_review owns long-term maintainability, layers and clean architecture.
- contracts_review owns clean code, smells and contract test fidelity.

Three independent Codex reviewers ran together after the adjacent INT8 recon and amended preflight, using the phase and both revisions. Static reads only. No project persona library.

## Verdicts

|Question|History|Layers|Contracts|
|---|---|---|---|
|Verdict|Amend|Amend|Amend|
|What hurts|Approval can predate an attempted send|Rechecking a consumed reply strands cleanup|A fake can carry authority across turns|
|Change|Capture the actual removal SHA at push|Compare the whole bound scope|Spend an on-disk proposal and reload|
|Biggest risk|Deleting a stamp for an unrelated change|Fresh turns cannot reproduce a turn fingerprint|Tests manufacturing the receipt|

## Adopted

|Change|Why|
|---|---|
|Record an immutable receipt in the common Git directory immediately before removal push. Pin original tip, removal SHA and digest of stable writer, origin, version and snapshot. Stop on persistence failure.|core/land-on-ref.ts:62–67 and core/git-seams.ts:31–34 expose that exact point. No inference from mere approval. Keep cleanup from overwriting the receipt.|
|Use an independent cleanup question and exact answer, both commit IDs when applicable and current binding. Consume once. Recheck receipt and authority throughout.|board-invocation.ts:67–94 and incoming managed-join.ts:62–86,230–244. The same decision cannot spend twice.|
|Rebind the entire writer like join-maintenance.ts:45–51. Use publishedPlan on the original and clearForUnjoin on the live tip.|export-request.ts:104–110 and unjoin-guard.ts:21–69 check different facts. Keep the actual paired handler and inject native observations only.|
|First green extraction proves the real private import and export. Red requires a cleanup-only question from a fresh requestSnapshot after a real discarded push. Then assert both windows, stale or missing proof, wrong answers and actor, changed history, exact survivors and metadata protection.|Incoming join-import.ts:31–50 and join-round-trip.ts:18–44 skip the caller. Reload proposal files, check exact text, spend conditionally and assert successful pushes before losing replies.|

## Not adopted, and why

Drop the preflight idea of approval-only evidence. A writer can be refused before port.push. A single parent lookup can locate the removal receipt after cleanup, while phase-writer.ts:139–206 remains the final transition authority. No public entry, new command, automatic retry or changes to other groups. No forks.
