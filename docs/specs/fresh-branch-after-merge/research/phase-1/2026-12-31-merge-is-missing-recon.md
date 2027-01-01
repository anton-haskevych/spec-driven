# Phase 1 recon: merged means the merge is missing

One wave, two explorers. Paths under `skills/spec/tools/`.

## Seam

One rule, `pullOf` (`publish/branch-rules.ts:27`), feeds four readers. All of them get rows from `seenPulls` (`pr/seen-pulls.ts:28`), which has no base, fork or merge commit.

| Reader | Commit meant | Git there |
|---|---|---|
| `commands/claim-branch.ts:17` | HEAD | yes |
| `sync/send-work.ts:130` → `sync/why-commits-wait.ts:13` | `look.head`. `push` sends that sha (`:132`) also when HEAD moved during `refresh()` | inside `folder()` of `sync/sender-ports.ts:81`, not exposed |
| `close/gather.ts:143` → `close/origin-seen.ts:45` | `head` read at `gather.ts:138` | yes, in the closure |
| `commands/crew/in-its-name.ts:20` → `closed()` | see below | `cwd` and runner |

`closed()` is called in `crew/land-cloud.ts:79` (`push`, which has the commit or sends HEAD) and `crew/deliver-lane.ts:58,61` (nothing goes yet, HEAD may go at `:64`). `closedBranch` is also asked by `commands/crew/cloud-objection.ts:37`, from the main folder and without a commit.

Binding: number and state come from one answer, `whyCommitsStay` keeps its rule, the `pulls` table stays, `cloud-objection` keeps its answer until phase 2, `prOf` changes in phase 3.

## Reuse

- `pullAnswer(json)` (`pr/pull-answers.ts:11`) parses one stored answer into base, fork and mergeCommit.
- Both paths that store a merged PR ask for all three fields. An open one from the open list has no merge commit.
- `contains` and `containsCommit` (`crew/read-landed-work.ts:40-52`), `containment` in `plan/merge-proof.ts:97`: the same question. Seven files import `contains`, `crew/shared-lane.ts` imports `containsCommit`. `core/local-commits.ts` is the precedent for a local Git helper in `core/`.
- `branch-rules.ts` may load neither Git nor `pr/seen-pulls.ts` by value. Types are fine.
- "unknown" from `contains` means that either commit is missing. Technical §1 wants a missing merge to be "no" and an unreadable tip to be "unknown", so that has to be told apart.

## Tests

- First test: the table of `pullOf` in `tests/saved-edits-rules.test.ts:48`. Command: `bun test ./skills/spec/tools/tests/saved-edits-rules.test.ts -t "PR of a branch"`. Expected failure: a merged PR with a newer closed one answers 5 instead of 3, and a contained merge still answers.
- `tests/claim-command.git.test.ts:80` covers claim and sender with real Git. It writes rows without `answer` (`:99`), so it needs `roundFor` with a `gh` answer (two lists, `pulls: 0`, shape as in `tests/board-round.ts:45`).
- `tests/origin-seen.test.ts:68` has no merged case. Its strict Git stub needs a `merge-base` answer.
- No test reaches `closed()` or `push` of `crew/land-cloud.ts` with a PR. A stubbed-Git test is missing.
- The fakes of `FolderPorts` are in `tests/send-work.test.ts:33,75` and `tests/simulator/folders.ts:81`. Simulated PRs have no merge commit, so they count as lacking, and `mayMove` stays right.
- No file nears 250 lines because of this. `crew/read-landed-work.ts` gets shorter.
