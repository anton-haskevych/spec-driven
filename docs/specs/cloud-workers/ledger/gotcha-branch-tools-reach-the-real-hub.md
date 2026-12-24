---
kind: gotcha
applies-to: [general, load-bearing]
created: 2026-12-23T21:05:28-08:00
---

# Never run this branch's tools without HOME and SPEC_HUB in a sandbox, also not to look

`bun skills/spec/tools/spec.ts …` in a worktree opens the real hub (`~/.spec-driven/hub.sqlite`) that every session on this computer
uses. A branch with a newer `SCHEMA` raises that hub at once, and its background work starts too. Set both `HOME` and `SPEC_HUB` to a
temporary folder first. For anything that only reads the board, use the installed plugin. `bun test` and `bun run verify` are fine.

Tell every helper you start (recon, reviewers, council), word for word.

Seen 2026-12-23 at 20:44: a reviewer ran `context status` in a worktree of `fast-spec-operations`. The real hub went to schema 12, and
the new hourly cleanup removed three finished folders.
