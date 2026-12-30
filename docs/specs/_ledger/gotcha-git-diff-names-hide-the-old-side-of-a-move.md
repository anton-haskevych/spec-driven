---
kind: gotcha
paths: [skills/spec/tools/**]
created: 2026-12-29T21:01:15-08:00
seen-in: [local-first-commands]
---

# `git diff --name-only` prints only the new path of a move: pass `--no-renames`

Rename detection is on by default for `git diff`, so a moved file shows once, under its new name. Whoever lays "what changed
here" over another copy keeps the old file too, and a renamed spec appears twice. Pass `--no-renames -z`. Plumbing such as
`diff-tree` doesn't detect renames unless asked.

To find what a checkout has beside main, one `git diff --merge-base <commit>` covers commits, staged and unstaged edits. It
knows no untracked files. `git status` does, but it walks every folder: 230 to 900 ms in CRM against about 60 ms. See
`workspaces/edited-here.ts`.
