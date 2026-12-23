---
kind: gotcha
applies-to: [phase 7+]
created: 2026-12-23T06:24:44-08:00
---

# With rename detection, Git lists half of a move

`parsePorcelainZ` drops the source of a rename, and plain `git diff --name-only` never prints it. Over 60 commits of this repository it named 1,943 paths and `diff-tree -r --no-renames` 1,947. A copy moved from tip to tip that way keeps documents that are gone. Always pass `--no-renames`, as `record/git-history.ts` does.
