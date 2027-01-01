# Phase 1 preflight: merged means the merge is missing

## Findings that change the plan

1. **`contains` alone can't give the agreed answer.** It says "unknown" for a missing merge and for an unreadable tip (`crew/read-landed-work.ts:45`). Technical §1 treats them differently. One helper beside it in `core/` answers "no" when only the merge is missing.
2. **The sender must ask about `look.head`, not HEAD.** `push` sends the sha of the look (`sync/send-work.ts:132`) after a wait of up to 30 s. So the port takes the tip.
3. **`Leaving` has no commit** (`sync/why-commits-wait.ts:10`), though `close/gather.ts:138` has just read it. It gets `head`.
4. **A forgotten commit in `push` would stay green** with tests of the rule alone. The cloud test goes through `push` with a commit that differs from HEAD, in both directions.

## Canon against the four readers

Caller → rows of the branch (`pr/seen-pulls.ts`, storage) → `pullOf` (pure policy) → `whyCommitsStay` or a message. Git comes in as a function (DIP). Policy has one owner and its callers only name the commit. House idiom holds: `*-rules.ts` decides, ports and adapters ask Git.

- Single source: three private containment questions become one in `core/`.
- Explicit dependencies: the tip is an argument everywhere, never a place.
- ISP: `pullOf` needs eight fields of `PrRow`, so its input is a `Pick`, and phase 3 can hand it rows of the stored lists.
- Guard check: `one-way-out` accepts `merge-base`. The import zones let `core/` run local Git. Neither notices a reader that forgets the commit, so the types have to: `contains` is a required argument.

## Amendments

1. New `core/contains-commit.ts`: `contains`, `containsCommit` and `containsMerge(git, tip, merge)`. `read-landed-work.ts` and `merge-proof.ts` lose their copies, all importers point to `core/`, without re-exports.
2. `pr/seen-pulls.ts`: `pullsOfBranch(hub, project, branch)` gives the columns, and base, fork and merge commit from `answer` when it is there. An unread row is left out.
3. `pullOf(pulls, main, contains)`: open, else newest merged into main that lacks, else a closed one newer than every merged one, else nothing. No base known counts as main. No merge commit known counts as lacking. "unknown" answers nothing.
4. `whyCommitsWait(…, { branch, head, held }, contains)`. `FolderPorts.contains(tip, commit)` from `sender-ports.ts`. `Leaving.head` from `gather.ts`.
5. `closed(commit = HEAD)` in `phaseBranchOf`. `push` passes its commit. `deliver-lane.ts` asks about HEAD.
6. `blockedThere` has no commit: every merged PR counts as lacking, as today.
7. Tests: the table, `leavesByItself` with a contained merge, claim and sender with real Git, and a new stubbed test for the cloud `push`.

## Defaults applied

- A merged PR into another base is ignored in the choice, but a closed PR older than it still says nothing.

## Forks for you

None.
