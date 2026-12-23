# Phase 7: the six commands after the cuts (2026-12-23)

Measured once at the end, three runs each, on commit eadc0b4c. A copy of CRM: main and 19 folders in the worktree list, 8 with all their files, 11 with spec documents only (sparse, a little cheaper to check). `origin` on the same disk, so a round over the network costs about 0.7 s more. `gh` a stub of 1.2 s. Nothing had changed between the runs. Other sessions kept the Mac busy (load 9 to 14), so these are upper values. "Before" is the same copy within the hour before, one traced run of each.

| Command | Before | Now | What is left |
|---|---|---|---|
| `board --json` | – | 0.8 s | |
| `ready` | 0.3 s | 0.3 s | |
| `list` | 2.3 s | 1.2 to 1.5 s | up to three `status` side by side with the rest |
| `crew tick`, nothing to start | 4.0 s | 1.8 s | 0.6 s working out main's states, 0.3 s in five `ps`, 0.2 s in 25 short Git calls |
| `plan show` | 4.5 s | 1.8 to 2.3 s | 1.0 s reading every spec of the checkout from disk, then the board |
| `crew launch`, refused | – | 1.7 s | as a tick |
| `crew launch`, existing folder | – | 7.9 s | the board twice (3 s), Git's look at the folder it takes (1.6 s), the published branch (0.4 s), the record from Git three times (0.8 s) |
| `crew launch`, new folder | 31.9 s | not measured again | `git worktree add` alone was 16.4 s |

The first run after main moved takes 0.5 s longer (merge bases). The first of the three ticks took 7.0 s with six `status` and isn't in the table. Why wasn't looked into. The coordinator had just been stopped and two worker folders were new.

**The goal of a second is met by `board`, `ready` and nearly by `list`.** It isn't by `crew tick` (1.8 s), `plan show` (about 2 s) and any launch.

## What would remove the rest

- **`plan show`:** take the other specs from main's documents in the hub, not from the checkout. About a second. The spec it shows has to stay the checkout's, because somebody may be editing it.
- **`crew tick`:** keep what is worked out from main and the board in the hub, by main's tip and the record's. About 0.4 s of every board. One `ps` per command, 0.2 s.
- **`crew launch`:** the trace shows the record read from Git three times. The candidates are the reads with `from: "clone"` (`crew/prepare-worker.ts:91`, `pr/load-layout.ts:26`, `plan/read-plans.ts:168`), not checked one by one. From the hub it would be about 0.8 s less. The two looks at the board are on purpose.
- **A new folder** costs what Git needs to write 77,000 files. Only a sparse or cloned folder would change that.

## The copy, second time

Built in 5.5 minutes with the script of the first note and these changes, all of which worked:

- Every step, the build too, ran under `sandbox-exec` with `(deny file-write* (subpath "/"))` and only the copy allowed, no network, no signals to others, the real `claude`, `codex` and `gh` not executable. While measuring the real folders couldn't even be read. Nothing reached the real CRM (checked: worktrees, branches, folders).
- The tools ran from a copy of this checkout, or the sandbox would have to read the real one.
- Folders that aren't needed in full: `git worktree add --no-checkout`, `git sparse-checkout set docs/specs`, `git checkout`.
- A crew: a small spec with two phases committed in the copy, `plan apply`, `progress.md` and a file in `reviews/` pushed to the copy's `origin`, then `crew start --spec`. Without the review nothing is started.
- `claude` was the fake of phase 5b's rehearsal. It starts a `sleep` per worker, so the crew sees a process. The coordinator keeps running: stop it by its number before measuring.
