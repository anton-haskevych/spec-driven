# Phase 1 preflight

## Findings that change the plan

- plan/pr-sync-send.ts:25–42 returns notes and failures together and may write twice. A successful return cannot prove the merge. plan/ops/spec-branch.ts:55–67 archives the previous PR in the successor commit.
- commands/crew/tick-ports.ts:19–24 allows cached facts after a failed refresh. commands/crew/tick-crew.ts:116–118 also drops the pending reason when no decision is made.
- plan/ops/tick.ts:67–75 accepts a same-session tick without comparing evidence. record/changes-here.ts:95–107 can report no rows after a failed read.

## Design against the caller

Keep domain comparisons pure. Crew publication owns pending causes, continuation owns transition evidence, the foreground caller owns action and rendering. Use result values per principles §15. The sender owns ordering and backoff. runtime-boundaries.test.ts:10–23 checks adapters, leaving the actual evidence contract to caller tests. Existing ledger principle-confirmed-transition covers the durable rule.

## Amendments

1. Keep the original merge identity through continuation. Verify archived identity, new cut and ancestry or recheck settlement. Guard merge and proof writes under current ownership.
2. Request a fresh observation after any attempted release write. Preserve the diagnosis and hold choices on failed refresh. Use existing refresh capabilities on this branch.
3. Validate every applicable row against sender replay and the actual seal. Check retained rejections and compare the published task, wording and evidence explicitly. Test a competing completion.
4. Move existing continuation cases to a helper registered from the named real Git suite before expanding coverage. Keep the initial failed-save assertion and check the positive retry.

## Defaults applied

Use the existing bounded sender wait once per foreground attempt. Use a short overseer wait while unresolved. Keep phase 4 project observation changes independent.

## Forks for you

None.
