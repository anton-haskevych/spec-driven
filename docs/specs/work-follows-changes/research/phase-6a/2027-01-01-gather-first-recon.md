# Phase 6a recon — gather first (2027-01-01)

Paths relative to `skills/spec/tools/`. Two explorers, one wave. Nothing was run.

## The seam

- `plan/upkeep-main.ts:26` → `boardUpkeep` → `writeRecord` (`plan/board-upkeep.ts:47`). `sync/published-specs.ts:44` and `commands/spec-status.ts:30` → `coverPublishedSpec` → `writeRecord` (`plan/published-coverage.ts:26`).
- A try repeats when the record tip is busy or its push is refused, five at most (`core/land-on-ref.ts:41,61-72`). A refusal by the plan ends it at once.
- Each try of upkeep pins main twice (`:48,62`; 8 Git processes each, 2 on the network), scans all worktrees, lists and diffs origin's branches, and lists the claims (`plan/upkeep-holders.ts:13-46`). Each try of the coverage pins main and reads its documents (`:27-29`).
- Required: a fresh record view decides in each try, the lease (`authorized`) is asked again, a claimed plan stays, a main that moved isn't written from, and a reopened spec gets a card.
- Inherited choice, not required: reading everything again in each try.

## Facts that bind the design

- `main_tip` in the hub is written only by rounds (`sync/tips.ts:27`). It is normally **behind** what `pinDefault` just fetched, and a round that listed earlier can store an older commit after our pin. Plain inequality is wrong.
- `newestMain` handles that, with one to three Git processes. Phase 8 wants a board plan that asks Git nothing.
- `storedMain(hub, project)` and `claimsOf(hub, project)` start no Git. `claimsOf` has unsent claims and those of other computers, as of the last round. Finding the project costs two Git processes (`cloneHere`), so find it once, outside.
- Nobody tries the coverage again after a refusal in the sender (`sync/send.ts:83-85`). Only the hourly upkeep or a later change would.
- A refused upkeep gives its lease back only when `pending`, `archives`, `moved` and `imported` are empty (`plan/upkeep-main.ts:28`). A try that filled `pending` and then refused waits up to an hour.
- `boardUpkeep` is the only async plan. `PreparedPlan` is named only in `record/write.ts`.

## Reuse

`storedMain`, `claimsOf`, `cloneHere`, `inHub`, `heldPlans` (the file publication goes on using it whole).

## Tests

- First test: in `tests/board-upkeep.test.ts`, the record loses three races. Expect the card or plan on the board, and one `worktree list`, one `ls-remote --heads` and one claims listing. Red today: four of each. Command: `bun test ./skills/spec/tools/tests/board-upkeep.test.ts -t "<name>"`.
- Second: a claim reaches the hub during the first push. Expect no `specs/<name>/spec.json`, and the other spec moved.
- Existing and dependent on reading main in a retry: only `board-upkeep.test.ts:175` with opt-out. Its racer edits the files under the same commit, which real Git can't do. Give it a new main in the hub.
- No test moves main or a claim between tries today.
- Fixtures: `withCommits` hides its calls and has no origin, so the project id is the common folder. Wrap the runner to count. The hub is shared within a test file, so clean up rows.
- Size: `tests/board-upkeep.test.ts` has 245 lines. New cases go to a new file with the fixture shared. Production files stay far below 250.
