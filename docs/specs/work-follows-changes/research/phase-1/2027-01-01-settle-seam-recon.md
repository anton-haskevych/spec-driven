# Phase 1 recon: the seam of the settle

One wave, two read-only explorers, read against the code by the lead. Paths are relative to `skills/spec/tools/`.

## The seam

`sync/look-main.ts:23` → `openUpkeep` → `upkeepOn().settle` (`sync/keep-current.ts:160-177`, lease, `at` from `prs_at`, `release_problem`) → `gitPorts().settle` (`:123-128`) → two halves:

1. `recordSeenPrs` (`plan/record-seen-prs.ts:25-41`). Makes its own Git, record port and evidence. Writes merge proofs, then sightings, then proofs again.
2. `settlePublished` (`sync/live-policy.ts:33-50`) → `settleLive` (`sync/settle-live.ts:54`) → `observeReleases`, `recordOlderMerges`, `publishLive`. Builds evidence, GitHub, `runsFromSource()`, `allowedStatuses(cwd)`.

**Callers.** `recordSeenPrs` and `settlePublished` have one each (`keep-current.ts:126-127`) and no test. `changedPaths` and `stillPublished` are used by `live-policy.test.ts`, the second also by `look-main.ts:47`. `settleLive` has a test with ports that are all made up. `UpkeepPorts` is faked in `fake-origin.ts` and `simulator/persons-computer.ts` and need not change.

**Binding.** No behavior change. `settle.ts` takes its ports from outside, `settle-ports.ts` is the only builder. **Inherited, not decided:** two evidence objects per settle, a second `remote get-url origin` in `recordSeenPrs`.

**Static rules.** All of `sync/` may go out (`lint/one-way-out.ts`), and no entry of `lint/exceptions.json` names these files. `import/no-cycle` applies. A production export that only tests use is reported as unused.

## What Git is asked in a settle

| Question | From |
|---|---|
| `merge-base --is-ancestor` | `core/contains-commit.ts:11`, `plan/git-ancestry.ts:5`, `live-policy.ts:40` |
| `log --no-merges … SHA --not HEAD refs/remotes/origin/main` | `addsNoCode` |
| `fetch … refs/pull/N/head` | commit and head both missing |
| `diff --name-only … SHA^1 SHA` | `changedPaths`, for every candidate in every settle |
| `rev-parse --show-prefix`, `remote get-url origin`, `rev-parse … --git-common-dir` | `documentsAt`. The last one starts no process: `commonDirOnDisk` answers it from files (`core/git-process.ts:61`) |
| `ls-remote --symref origin HEAD` | only while publishing |

Real Git 2.54, `--is-ancestor`: ancestor 0, sibling 1, missing commit 128, all without stdout.

## Reuse

- `tests/many-folders.ts`: `asked`, `during`, `SPEC_HUB` set and restored, `saw` for the `synced` row.
- `fakeRecord`, `historyOf`, `stepTo` and `storeStep` as `fakeChanges` uses them (`fake-record.ts:94-99`): a settle reads the board from the hub, so its own writes have to get there.
- `record-factories.ts` for documents, `storeMergedPull` as the model for `pulls`.
- `simulator/one-search.test.ts:34-43`: exact counts, small beside large.

## Testing

**First test.** `tests/simulator/one-settle.test.ts`: a settle on the made-up board puts `merges` with the merge commit on a phase whose commit is in the PR, and not on one whose commit is a sibling. `bun test ./skills/spec/tools/tests/simulator/one-settle.test.ts`. Expected failure at first: the phase has no `merges`, because `fake-history.ts` doesn't know `refs/remotes/origin/main`.

**Obstacles**

- `recordSeenPrs` can't take a fake record. That is the smallest seam needed before the first test.
- `runsFromSource()` is true in every checkout, so the release half returns "source checkout". It has to be a port.
- `observeReleases` returns at once when a check has `checked >= at` (`release-observe.ts:57`), so a second settle at the same `at` counts too little.
- `MAX_COMMITS = 10`: a large board needs several settles until nothing is left to do.
- `fakeRecord().readBlob` hashes all files of all commits for each document.
- A strict runner that throws inside the settle is swallowed in `upkeep.settle` (`keep-current.ts:168`). Calling the settle itself shows it.

**Sizes.** `keep-current.ts` 225 lines, gets smaller. No file comes near 250 by this change.
