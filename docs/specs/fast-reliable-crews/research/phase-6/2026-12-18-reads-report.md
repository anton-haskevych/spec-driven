# Phase 6 measurements, 2026-12-18

Compared the post-migration baseline `170dd744` with the phase 6 code through the transcript change in this commit. Both used Bun 1.5.0 (9749a871a), Git 2.54.0 (Apple Git-157) and the same Apple M1 Pro. Inputs, fixture setup and cleanup were outside the timer. Each timing excludes one warmup. Times are milliseconds, shown as median (min–max). These are observations under shared machine load.

| Read | Samples per version | Before | After | Runner calls per read |
|---|---:|---:|---:|---|
| Published status, 513 specs | 6 | 689.62 (672.52–709.69) | 640.13 (628.47–662.67) | 72 → 70 |
| Four stale session documents for one checkout | 6 | 92.74 (88.62–106.77) | 22.09 (20.68–28.63) | 12 → 3 |
| Named hit, 520 inventory entries | 9 | 14.638 (11.102–17.775) | 0.896 (0.660–2.012) | 0 → 0 |
| Named miss, same inventory | 9 | 13.508 (11.909–18.155) | 0.744 (0.527–1.289) | 0 → 0 |
| Named hit, 18 repository specs | 9 | 0.558 (0.523–0.826) | 0.270 (0.220–0.587) | 0 → 0 |
| Named miss, 18 repository specs | 9 | 0.547 (0.489–0.708) | 0.259 (0.205–0.321) | 0 → 0 |
| Find transcript, read and parse 6,149,143 bytes | 9 | 3.461 (2.695–4.234) | 1.099 (0.931–1.332) | 0 → 0 |
| Parse the same in-memory text | 9 | 2.108 (1.654–3.053) | 0.013 (0.004–0.073) | 0 → 0 |

## What the measurements cover

- An instrumented copy of the Codex case in `tests/claims-live.git.test.ts` alternated implementations on one checkout. The published commit was `927c3154787dd0fbd2af1532811b9d5ca5463304`. A real local Git origin held alpha plus 512 synthetic entries split across top and nested roots. The checkout had an unsent edit. Both implementations saw the same simulated host inventory and immediate GitHub error. The whole observation output matched exactly, and the test checked local edits and remote refs again. PR lists went from two to zero. The ordinary managed reader still lists open and recent PRs. These figures exclude model startup and actual network latency.
- The status times in order were 673.92, 709.69, 684.98, 672.52, 694.25, 708.07 before and 643.80, 631.00, 642.33, 637.92, 662.67, 628.47 after. Each version listed worktrees once. The separate claimed legacy board fixture went from three listings to one. An unreadable list still preserves unknown claims and blocks a runtime read.
- The local work probe used `withLocalWork` with one changed file and four records in a real disposable clone. Each record reported zero commits ahead and one edit. The next refresh test added a second edit. Failed status and incomplete ahead counts were retried.
- A published file review check took 9 → 8 Git calls. An ordinary update orientation took 6 → 5. Each retained its separate claim lookup. The update still refused an aliased checkout. The runner drained both streams and sampled the deadline at exit. No timing claim is made for the text and JSON changes.
- Lookup and transcript samples alternated order. All discovered names matched ordered inventory filtering, including duplicates, punctuation and a case-only miss. A literal path followed a symlink excluded by ordinary discovery. Matching the first character as a glob class forces directory entry matching. The transcript contained 2,800 older turns plus a tool result, malformed line and two final replies. The file is still read in full.

## Verification boundary

The Bun gate uses native test discovery with Git tests and fixtures excluded. Disposable violations verified the parent caught a swallowed Git failure and an early exit, and CI rejected a raised lock against its trusted base. A copied version CLI rejected mismatched manifests and updated all three in the copy. No release metadata was changed in the checkout.

The larger publication run had one lost-release failure during concurrent source edits. That case passed separately on fixed copies of the migration and the later runner changes. The fixture compares the current package against a copy. The exact cause of the original failure was not proven.

All host-side checks used Codex and disposable doubles. An execution sandbox protected the installed Claude binary, including a nested child denial probe. No live Claude installation, real GitHub latency or full group F pre-PR suite is attested here.
