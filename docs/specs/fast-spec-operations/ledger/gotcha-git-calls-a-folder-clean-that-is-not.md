---
kind: gotcha
applies-to: [phase 11+, load-bearing]
created: 2026-12-23T20:58:27-08:00
---

# Git calls a folder clean that isn't

Whoever deletes a folder asks `workspaces/why-folder-stays.ts`, never `git status` or `git worktree remove` alone.

- `git worktree remove` doesn't look at ignored files. A rehearsal lost `.env.local` and a database that way.
- `status.showUntrackedFiles=no` makes it delete untracked work too.
- `git status` ends with 0 for a folder it can't read. It only writes a warning to stderr.
- `--ignored=matching` names `dist/` and not the database in it. Without `matching` it folds a whole folder of ignored files into one line, `sub/.env` becomes `sub/`.
- The main folder's `.env.local` can be a link into the folder that goes. Its bytes are the same then, and it is no copy.
- Names prove little. CRM has an `out/` beside a `package.json` that holds the databases and reports of a studio's move.

A test with a canned Git stays green with wrong flags, so `trees-uncommitted.git.test.ts` runs the real command.
