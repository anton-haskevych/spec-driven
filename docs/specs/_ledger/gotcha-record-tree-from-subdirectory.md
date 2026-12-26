---
kind: gotcha
paths: [skills/spec/tools/record/ref.ts, skills/spec/tools/core/land-on-main.ts]
created: 2026-12-26T15:44:00+00:00
seen-in: [one-board]
---

# Read the whole record tree from a nested project

Running `git ls-tree -r -z HEAD` under skills/spec/tools lists backlog/items.ts and omits
root files. Use `--full-tree` to see root-relative paths, including board cards outside the
project prefix. Apply the project prefix only to the default branch.
