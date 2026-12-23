# Phase 7: the commands after the three last cuts (2026-12-23)

Measured once, on `c7fdc5f2`, in a new sandboxed copy of CRM built like the second one. Main and 19 folders, 8 with all files. `origin` on the same disk, so a round over the network adds about 0.7 s when the last one is older than 15 s. `gh` a stub of 1.2 s. Load 6 to 19, so these are upper values. Nothing had changed between the runs.

| Command | Second measurement | Now | Runs |
|---|---|---|---|
| `ready` | 0.3 s | 0.4 to 0.5 s | 3 |
| `board --json` | 0.8 s | 0.9 to 2.0 s | 3 |
| `list` | 1.2 to 1.5 s | 0.9 to 2.0 s | 3 |
| `crew tick`, nothing to start | 1.8 s | 1.2 to 1.7 s, one of 3.0 s | 7 |
| `plan show`, spec with a crew | 1.8 to 2.3 s | 1.4 s, two of 2.4 and 2.5 s | 6 |
| `plan show`, spec without a crew | – | 2.8 to 3.5 s, 1.2 s of it GitHub | 3 |
| `crew launch`, existing folder | 7.9 s | 6.3 s | 1 |
| `crew launch`, new folder | 31.9 s before phase 7's cuts | 22.7 s, 17.2 s of it `git worktree add` | 1 |

Why some runs were slower was not looked into. Other sessions kept the Mac busy. One more tick took 5.2 s, but it started a worker. `crew launch` does real work, so it doesn't count against the goal of about a second.

## What was cut

- **`plan show`** takes the other specs from main's documents in the hub. The spec it shows is still the checkout's, and a spec main doesn't have yet is read from the checkout.
- **A phase is summarized when somebody asks.** A profile showed that rendering the Markdown of all 2,100 phases cost about 0.2 s every time specs were worked out, for text nearly nobody shows. The board, a tick and `plan show` all paid it, so this one helps the tick too.
- **A launch reads the record from the hub.** All three reads from Git were in `crew/prepare-worker.ts`: the progress of the phase, the ship mode and the lane.

## Left out: one `ps` per command

A tick starts four, 0.06 s each, and they answer different questions at different times: which processes exist at all (for a lock left behind), whether the caller is a live overseer, how the crew's workers are, and who is at work once the board was read. The last has to be newer than the round, or a tick decides by an old look. Only two of them could share an answer, which saves 0.06 s and needs a value handed through three layers.

## For the next copy

- `/bin/ps` may not run inside the sandbox, because it is setuid. The profile needs `(allow process-exec (literal "/bin/ps") (with no-sandbox))`.
- Set the copy's main folder to `origin/main` before the small spec is committed, or its push is refused.
- Stopping the coordinator while it starts a worker leaves that start open for two minutes.
- After two tries without a commit a launch needs `--note`.
