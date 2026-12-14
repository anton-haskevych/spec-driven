# Phase 2w · Personal preflight

## Findings that change the plan

1. runtime/codex/coordination-request.ts:97–102 has no field or record sync path. Exercise the existing standalone callers and route explicitly typed requests with board readers through coordination. Keep public activation closed.
2. card-source-request.ts:36–40 binds only card and quote. Match every supplied flag, preserve quoted operands and derive only omitted time and session defaults. A compact quote cannot select arbitrary metadata.
3. board-end.ts:62–79 excludes field instruction evidence. Keep the consumed binding through cleanup, verifying the exact field request, current stamp and lack of prior registration.
4. record-sync.ts:80–95 reopens the turn after selecting a field. Pass the original binding and selected queue snapshot forward. Preserve fieldHistory and the existing separate decision for destructive local removal.
5. plan/pr-sync-send.ts:143–148 and paired-cards.ts:59–74 return push results. Check the actual record tip at the writer boundary before reporting success. Keep uncertain work and never resend from the spent turn.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Name the selected instruction in field-request.ts |
| Functions | Bites | Separate field settlement from publication in field-request.ts |
| Comments | Inert | |
| Objects and data | Bites | Keep BoardBinding at the adapter |
| Errors | Bites | Preserve Result and pending-end per board-end.ts, house rules over exceptions |
| Boundaries | Bites | pr-status-command.ts records raw API data |
| Tests | Bites | Assert one effect plus zero reply stages in board-command-checks.ts |
| Classes | Inert | |
| Simple design | Bites | Reuse bound.consume in board-invocation.ts |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency | Bites | plan/instruction.ts remains independent of runtime |
| Circles | Bites | Paired writers supply I/O to record plans |
| Crossing | Bites | Preserve CardScope and PrSyncScope |
| Humble object | Bites | Keep capture in board-host.ts |
| Policy and detail | Bites | Keep statusChange in plan/pr-sync-send.ts |
| REP | Inert | |
| CCP | Bites | Field receipt and cleanup change together |
| CRP | Bites | Separate record routing from phase dispatch |
| ADP | Bites | No import of coordination-request from field-command |
| SDP | Bites | Shared instruction checks depend only on values |
| SAP | Inert | |
| Screaming architecture | Bites | Name the board operation in its domain |
| Outer tests | Bites | Exercise record-plan-changes.git.test.ts |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | The editor selects a field, the writer verifies the lease |
| OCP | Bites | Leave independent 4j card-idea routing intact |
| LSP | Bites | Keep BoardReaders refusals |
| ISP | Bites | No PR reader required for a field |
| DIP | Bites | Keep installed catalogs behind boardHost |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Distinguish local conflict and published field in field-conflict.ts |
| Identity | Bites | Use sameActor and exact queue bytes |
| Invariants | Bites | Leave prior-value checks with fieldPlan |
| Aggregate | Bites | One leased record child per edit |
| Across aggregates | Bites | PR observation cannot change GitHub |
| Repository | Bites | gitRecordPort owns remote readback |
| Factories | Bites | Use boardCommands and setup |
| Services | Inert | |
| Events | Inert | |
| Context and kernel | Bites | Share instructionText across host adapters |
| Translation | Bites | Retain readPrObservation |
| Wire | Bites | Preserve attempt codecs in record/replay.ts |
| Specification | Inert | |
| Pure checks | Bites | Test flag boundaries without I/O |

## Amendments

1. First regression as proposed. Exercise independent field, source, queue and status writes, exact changed bytes, actor, lease and no repeat. Add base drift and verify passive routes against pending work.
2. Keep raw receipts private. Reuse the original selection and existing atomic consumption for direct operations. No automatic destructive drop. Preserve earlier preview evidence and genuine choices. Use the active-plan.ts:160–206 precedent for paired transcript authority.
3. Split dispatch within the cap. Verify actual remote landing and retain unresolved receipts. Keep original source edits tied to the exact selected session, target and queue. The fast Git tripwire excludes *.git.test.ts and cannot see unrelated subprocesses. Keep the 850ef0a7 recording guard, separate audited Git slice and avoid host drivers.

## Defaults applied

Use the full ordered instruction for explicit card metadata. Keep ambiguous or unsupported scopes held. Use one private board operation per selection.

## Forks for you

None.
