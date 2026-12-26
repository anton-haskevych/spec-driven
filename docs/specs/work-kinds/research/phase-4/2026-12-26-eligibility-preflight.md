## Findings that change the plan

- graph/nodes.ts:85 loses the kind and waits in files. plan/state-source.ts:70 conflates incomplete plans and unfinished phases. Keep unreadable plans separate from residual work.
- ready/work-waits.ts:70 sees even completed consumers. Use reference matching again with open consumers at runtime. A whole-spec reference must not make an otherwise unused check its own blocker.
- crew/completion.ts:73 and :87 both require all phases. Changing just one cannot allow delivery. commands/crew/crew-board.ts:186 also asserts no open phase. At 244 lines it needs a separate report helper.
- cards/coverage.ts:10 counts merged as finished. Preserve the actual stage and require release for joined code. Keep named coverage independent from whole-spec eligibility.

## Design against the callers

Clean Code and DDD point to a pure core eligibility predicate separate from the evidence for completion. Clean Architecture and SOLID keep phase documents and record reads outside that predicate. close/scope.ts:81 and plan/ops/live.ts:47 need the same facts, with fresh board evidence for the write. crew/completion.ts:90 retains the PR and ownership checks. tests/runtime-boundaries.test.ts checks rule imports but cannot detect an incorrect launch. Use the simulator for that.

## Amendments

1. Carry open waits and work from each plan source. Use shared eligibility for graph, status, whole waits and proposals. Leave release proof and named obligations intact.
2. Filter after ranking for automatic execute. Keep claims and file ordering independent. Render reasons for the reference that created each wait.
3. Separate delivery from residual work and exercise every kind in the simulator.

## Defaults applied

Use explicit open consumers for checks and preserve the old no-code fallback. Keep stage vocabulary until phase 5.

## Forks for you

None identified.
