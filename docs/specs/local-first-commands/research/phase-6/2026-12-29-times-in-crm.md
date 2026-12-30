# Phase 6: times in a large project (2026-12-29)

Source of record, do not edit. The check from `pr-opening.md`, in CRM: 71 worktrees, 551 specs, a spec with 42 phases. The branch with main (2.131.0) merged, on a copy of the real hub (104 MB), at load 9 to 12. Nothing was sent.

| Command | This branch | 2.130.0 |
|---|---|---|
| `plan revise --apply` | 0.91 s | |
| The same `--apply` again | 0.51 s | |
| Preview | 1.64 s | |
| `plan show` | 1.4 to 1.6 s | 1.9 to 2.5 s |
| `list` | 1.8 to 2.1 s | 1.9 to 2.2 s |

So the save is under a second and the three reads are not. `plan show` spends about 0.3 s reading rows from the hub, 0.3 s in 17 Git calls and most of the rest parsing documents. Where it goes for `list` and the preview was not looked at. None of it waits for GitHub.

The preview and the saves were timed once each, and not with 2.130.0. In this repository the save took 0.29 s and the preview 0.33 s.
