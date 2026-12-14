# Phase 2h caller preflight, December 12

## Findings that change the plan

1. board-invocation.ts:43–55,103–111 hardwires discovery even with catalogs. Inject only external observations into the existing binder. Preserve the same receipt file, prompt, consumption and lease. A direct call to board-action.ts:84 would miss all four other entry points.
2. paired-plan.ts:139–194 and phase-structure-source.ts:79–135 already bind complete preview bytes and published documents. Carry the approved structure and guarded progress reader into the send. A tip alone cannot authorize the files.
3. field-conflict.ts:79–115 requires parent ancestry and exact previous owner. Keep the separate discard approval and existing multi-entry behavior. field-request-preview.ts:102–139 binds queued bytes. Keep the approved receipt unchanged through the lock.
4. plan-apply.ts:60–138 owns source hashes, cleanup and stub creation. Keep this lifecycle. Replace only the send with a byte-checked decision.
5. tests/real-git-allowlist.test.ts:32–76 excludes standalone fixtures from collection. Explicitly register them and exercise application commands. The tripwire does not guard host probes.

## Clean Code

|Rule|Verdict|Consequence|
|---|---|---|
|Names, functions, errors, objects|Applies|Use BoardReaders for external inputs, separate leased decision from question and return Result.|
|Comments, boundaries, tests, simple design|Applies|Record runner calls. Keep the approval observable in Git. Reuse typed fixtures.|
|Classes|Inert|No new class.|

## Clean Architecture

|Rule|Verdict|Consequence|
|---|---|---|
|Dependency direction, boundaries, component cohesion|Applies|Keep session and turn binding in runtime, outbox lineage in record. Avoid reverse imports from board-decision into its caller.|
|Policy, test separation, stability|Applies|Keep shared planners, native invocation and recording observations distinct.|

## SOLID

|Rule|Verdict|Consequence|
|---|---|---|
|SRP, OCP, ISP, DIP|Applies|Expose a narrow capture boundary. No flag to skip verification.|
|LSP|Applies|Exercise real Git leases with isolated transport.|

## DDD

|Rule|Verdict|Consequence|
|---|---|---|
|Aggregates, identity, values, invariants|Applies|Pin one board tip and complete batch, exact actor, join and prior value. Keep the handoff receipt independent.|
|Repositories, factories, services, translation|Applies|Use gitRecordPort, installedFixture, existing typed field and structure commands. No new storage format.|
|Events|Inert|No new events.|

## Amendments

1. Add a BoardReaders input at bindBoardInvocation, analogous to phase-binding.ts:33–49 for recorded environments. Preserve native defaults. Do not touch common phase dispatch.
2. Connect applyBoardDecision to structural confirmations, plan creation and single field requests including replay under sessionBinding, workspace lease and current writer checks. Compare exact approved bytes where available, regenerate source under lease, pin operation, queue and session. Keep existing paired adapters for unaffected operations and host. Preserve explicit keep-published guard.
3. Register the proofs, add real request and reply cases with stale input, disconnect, conflict and lost response and rerun retained note coverage. No test filter edits. New modules for binding and sends keep existing large units intact.

## Defaults applied

Use existing private command vocabulary and the existing eligible conflict discard policy. Only uncertain sends queue. No activation.

## Forks for you

None.
