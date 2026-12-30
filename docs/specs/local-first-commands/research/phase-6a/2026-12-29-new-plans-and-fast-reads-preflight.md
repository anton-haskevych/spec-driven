# Phase 6a preflight: new plans save here, reads under a second (2026-12-29)

Source of record, do not edit. Input: the recon beside this file. Paths are relative to `skills/spec/tools/`.

## Findings that change the plan

1. **"Save it like phase 6" loses a plan silently.** `newSpecPlan` answers `unchanged` when the spec exists (`plan/new-spec.ts:32`), and the sender drops that without a word (`record/next-group.ts:92`). Right for a retry, wrong for a second author.
2. **The first write of a project can't be saved here.** There is no board in the hub to plan on (`record/save-change.ts:68`).
3. **`boardBase` waits before the push does** (`plan/board-base.ts:16`). Moving only the push would leave the wait.
4. **`confirmedIn` is not the problem** the hand-off note took it for. It takes about 15 ms. Unread bodies and repeated Git calls are.
5. **A registration would hold starts and completion** if it counted as a change of the plan (`close/board.ts:39`).

## Clean Code, Clean Architecture, SOLID and DDD against the change

- **Bites, one owner per fact.** What a kind means to starts and closing belongs in its row in `CHANGE_KINDS`, as `about` does for cards. `affectsSpec` switches without a default, so a new value can't be forgotten.
- **Bites, dependency rule.** Planners know no Git, files or hub (`gotcha-planners-are-loaded-by-every-reader`). The new plan's planner gets finished documents, never the draft or the folder.
- **Bites, strict once and forgiving later** (`decision-a-revision-is-saved-as-steps`). Waits of the draft are checked when it is saved. On the way they are not a reason to lose a whole plan.
- **Bites, no flag arguments.** `endSession(…, { later })` has one behavior left, so the option goes.
- **Violated, fix here.** `isArchivedPr` (`plan/pr-sync.ts:89`) builds a list to answer yes or no. `readSpecQuestions` and `readSpecPrDocs` each search all paths. The view knows its paths in order and should answer "in this folder".
- **Violated, out of scope.** `loadBoardBase` builds a node for every spec to show one. Phase 3 left that for the board on purpose.

## The amended plan

1. **Kind `newPlan`** (`about: "spec"`, `goesFirst`, `keptWhenDropped`, `mostOps` 500). Arguments: `spec`, the finished spec and phase documents, the seed of its card and the card's number. Read strictly at replay, like a revision.
2. **Planner** in `plan/new-spec.ts` beside `newSpecPlan`. The same plan is there: `unchanged` (`joinedAt` and `joinedFrom` agree). Another one is there: refused, kept whole, and everything of that spec saved behind it is kept too (`taken` takes a folder). The card's number is somebody else's by then: the card gets another one and the old number is `taken`, also when the plan lands.
3. **Kind `session`** (`about: "session"`, which concerns no spec's plan). Arguments: mode, spec, title, plan version as seen, facts and time. The board has something newer of the same session: `unchanged`. `session end` always notes and leaves the rest to the sender.
4. **The first thing on a project's board** is written directly, as today, by one helper both commands use.
5. **`boardBase` gets a sibling** that takes the newest main this computer knows. The live one stays for joins and cards.
6. **`plan apply` again after a crash:** when the board has these very phases, it only writes the missing `progress.md`.
7. **`session` needs `hub`** for `register`, and gets the command's `deps`.
8. **Reads:** `pathsIn(view, folder)`, `isArchivedPr` without a list, `DurationFormat` made when used, board documents parsed once per view, bodies only for files a board reads, main's commit not looked up when this clone's own `origin/main` is that commit, repeated questions to Git asked once per command.
9. Measure again after each step and stop at one second.

First test as in the recon.

## Defaults applied

- `register` still brings the main folder up to date first. Whoever registers reads the specs next, and that is another duty than the document.
- `plan apply` answers with `saved here, not sent yet`, like every other change.
- Measured times go into this folder. No timing test.

## Forks for you

None.
