# Phase 3 recon: what starts a settle, and what only the repeat repairs

Paths are relative to `skills/spec/tools/`. Two read-only explorers, a read of every file named here, and one count on a made-up board.

## The seam

- A round → `refresh` (`sync/keep-current.ts:118`) → `mayStartSettle` (`sync/judged-projects.ts:40`) → a process → `Upkeep.settle` (`keep-current.ts:161`) → `settle` (`sync/settle.ts:36`) → `noteJudged` (`judged-projects.ts:62`).
- `noteJudged` reads only `nextRead`. Everything else is looked at again after 5 minutes (`AGAIN_MS`), however it ended.
- Both halves already share one set of answers. A quiet settle still asks `rev-parse --show-prefix` and `remote get-url`, both through `documentsAt` (`mainline/main-documents.ts:33`), though it holds the hub and the project.
- One changed spec: 7 Git calls with 10 specs and with 1,000. A settle of 1,000 specs without news takes about 0.3 s.

## What the repeat repairs today and no ending shows

1. GitHub gave no answer: `observe` keeps the earlier reason (`sync/release-observe.ts:94-114`), so it looks like a wait.
2. One text stands for all merges (`waiting ??=`, `sync/settle-live.ts:85-90`). "awaiting manual release" can hide a release that runs.
3. A merge with an old row beyond the ten of one pass. A row that was `settled` counts as decided, also when its files are missing now (`settle-live.ts:109`).
4. A spec that was claimed only while the settle ran (`plan/ops/live.ts:62`).
5. A missing commit behind any other wait (`sync/settle.ts:54`). `one-settle.test.ts:42` pins that it is hidden.
6. A "no" from a cut clone. It isn't kept, and nobody hears about it.
7. An allowed status that changed in a file. Accepted in `technical.md`: a day at most.

Everything else is in the stamp or ends as failed: [board writes, PRs, main, settings, claims that last, lost races, leases].

## Older merges

`owedMerges` opens every spec that `olderMerges` has, by the same tests. **One case is missed:** `withReplacedMerges` (`plan/seen-prs.ts:75`) compares only the number. After a final PR its lanes have the same number and no head, so once somebody opens a new PR from `feat/<spec>`, the one document with a head is dropped. The spec then refuses every write, or the merge is overwritten and never proven. Run with the real functions: the second way saves it today.

Unproven older merges are also sent to GitHub and take places among the ten. No text is lost without them: a reason is only shown for merges that are on the phase (`context/release-lines.ts:17`).

## Testing

- First test: a settle that ended with nothing open isn't due after five minutes and is after a day. `settle-start.test.ts` pins the five minutes today.
- Missing: a round in `manyMerges` that starts a settle only when one is due, a claim in it, and a Git that dies.
- `settle-live.test.ts:140` is the only test of the second way, and calls `settleLive` alone.
