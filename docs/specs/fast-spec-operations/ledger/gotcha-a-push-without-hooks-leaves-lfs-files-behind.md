---
kind: gotcha
applies-to: [phase 10+]
created: 2026-12-23T21:41:06-08:00
---

# A push without hooks leaves Git LFS files behind

Git LFS sends its files from the pre-push hook. With `--no-verify` only the note about the file arrives, and a later `git push` says "Everything up-to-date" and never sends it.

- A new push that skips hooks asks `whyItStays(git, sha)`, which holds such a commit. One that runs them passes `runsHooks: true`.
- `merge-back` skips hooks too, so a lane sends the commit with `spec.ts push` first.
