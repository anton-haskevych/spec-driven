## Findings that change the plan

cards/coverage.ts:17 already uses phaseComplete for joined coverage. page/phases.ts:7 still treats merged and done as live. graph/nodes.ts:99 drops the legacy code bit. board/model.ts is 247 lines and board/lanes.ts is 227. Keep added types and policy small and separate.

## Principles against phase 5

The plan owns display stages, independent of proof and status decisions. Preserve delivery-history.ts:24–45 and the legacy file completion contract. Keep renderers pure and retain raw evidence. The runtime import guard in tests/runtime-boundaries.test.ts does not check display parity. Exercise actual view callers.

## Amendments

1. Reuse phaseStage and supply the same PR and kind facts to table, list and focus. Format one summary by kind and separate release waits.
2. Partition display rows after placement without changing crew eligibility. Add only proven follow-ups from finished plans, preserving holds, waits and approvals.
3. Reuse card tag readers and stage facts in page models. Keep card closure independent. Raise both view versions and update agent instructions.

## Defaults applied

Keep progress numbers in JSON for existing readers. Use a generic release wait where detailed evidence is absent.

## Forks for you

None.
