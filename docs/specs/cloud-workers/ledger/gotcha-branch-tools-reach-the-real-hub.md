---
kind: gotcha
applies-to: [general, load-bearing]
created: 2026-12-23T21:05:28-08:00
---

# Run this branch's tools only on a copy of the project whose one remote is a bare repository on this computer

Never run `bun skills/spec/tools/spec.ts …` in a real worktree, also not to look. It opens the hub every session on this computer uses,
and its background work can push and remove folders. A trial run needs all three:

1. a copy of the project whose only remote is a bare repository on this computer
2. `HOME` in a temporary folder
3. `SPEC_HUB` in a temporary folder

`HOME` and `SPEC_HUB` alone are not enough: with an empty `SPEC_HUB` the old code still removed a real-looking folder. For anything that
only reads the board, use the installed plugin. `bun test` and `bun run verify` are fine. A test that starts a child with an environment
of its own passes `SPEC_HUB` on.

Tell every helper you start (recon, reviewers, council), word for word.

From the release with `fast-spec-operations` 12aa on, a source checkout pushes nothing and removes no folder when a remote of the clone is
on a network. A lane cut before it has no such guard until it has merged main, and neither has code copied without its `.git`.

Seen 2026-12-23 at 20:44: a reviewer ran `context status` in a worktree of `fast-spec-operations`. The real hub went to schema 12, and
the new hourly cleanup removed three finished folders.
