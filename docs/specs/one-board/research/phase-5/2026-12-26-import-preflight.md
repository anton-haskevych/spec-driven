# Findings that change the plan

- core/land-on-main.ts:62-69 hashes absent text as empty. Use publish/commit-onto.ts:15 for actual removals.
- mainline/committed-files.ts:17-18 excludes archives. Inventory literal paths with NUL separation at each
  pinned main tip, reserving each destination before choosing the next.
- cards/backlog-card.ts:49 compares only the quote. Reuse the original path and compare raw blob evidence
  in list and landing. cards/read.ts:16 skips unreadable cards, so treat uncertain origins conservatively.

## Ownership and checks

The shared card planner owns import identity, masking and validation. Keep command and Git imports out
of pure policy per tests/runtime-boundaries.test.ts:111-150. The project uses refusal values. Keep
one invalid item from poisoning its peers. Git supplies immutable creation facts, the card owns its
current fields, and upkeep coordinates the separate writes. tests/board-upkeep.test.ts:234 is near
the cap. Use a separate file for batch cases. Exercise real Git only in tests/land-on-main.git.test.ts.

## Amendments

1. Add imports after repairs in the evolving view. Record the card ID and raw blob in the creation
   commit for both automatic and manual imports. Recompute on a race.
2. Read creation pairs in bulk. Compare legacy creation fields and original quote conservatively.
   Keep uncertain or changed files visible. Deliver counts and pending reasons through upkeep notices.
3. Replan archives and banners together even when the record is unchanged. Test competing names,
   protected main, retries after interruption, unchanged checkout and disabled boards.

## Defaults applied

Keep record and hub layouts stable. Use local history for reads. No live migration.

## Forks

None.
