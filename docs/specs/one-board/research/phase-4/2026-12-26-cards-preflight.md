# Findings that change the plan

- commands/card/import.ts:21 passes the file to cards/backlog-card.ts:16. The first test in tests/backlog-card.test.ts:28 should fail because import currently writes idea. commands/card/flags.ts:41 also accepts it. Keep cards/card-doc.ts:10 readable and hide the legacy label in cards/list.ts:64, cards/cover.ts:48, cards/plans.ts:98 and page/render-card.ts:10.
- commands/list.ts:87 searches after cards/backlog-card.ts:35 has lost commitment, assignee, origins and linked cards. Search full records first. At :59 plan errors precede file reads. Return local files with a warning only for human reads and preserve plan errors.
- board/load.ts:190 counts files. board/lanes.ts:83 forwards the count. Retain JSON and add the card display before rendering, keeping board/model.ts (247 lines) small. page/plan-rows.ts:17 repeats multi-tagged cards. Split before grouping and keep details accessible.
- tests/workflow-parity.test.ts:60, context/overview.ts:34 and runtime/package/candidate.ts:16 assume a filename per mode. Check both real capture paths independently.

## Engineering principles against card views

Use pure card policy for classification and date-aware ordering. A stored commitment belongs to the record schema, capture vocabulary to input and display. Keep the existing projection for compatibility. The shared comparator feeds board/rank.ts:20 and must keep crew order. Keep alias identity separate from guide selection and host-specific write decisions. Use fake records and real renderers to assert visible IDs and unchanged state.

## Amendments

1. Change capture and import, then exercise legacy records through the callers.
2. Resolve guide names once for both hosts and package inventory, ship with the aliases and parity changes.
3. Share the pile rule across card readers, apply filters before folding, and search the original file slug even after linking. Keep both notices.
4. Supply the date at the edge to a card-only comparator.

## Defaults applied

Keep explicit filters expanded. Use the existing file fallback when the board is off. Treat a covering ref as a link including prep.

## Forks for you

None.
