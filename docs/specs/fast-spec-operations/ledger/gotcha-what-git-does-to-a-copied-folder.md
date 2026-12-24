---
kind: gotcha
applies-to: [phase 10]
created: 2026-12-23T18:24:36-08:00
---

# Git facts the saved copy rests on, each one tried

- **`git add -A` keeps what is staged already,** ignored files and a `.env` too. Leaving the path out of `add` doesn't take it out of the index.
- **One unreadable file or an empty nested repository makes `add -A` stage nothing** (exit 128). With `--ignore-errors` it stages the rest and exits 1.
- **`git restore` and `read-tree -u` overwrite an ignored file without a word.** Look for files in the way first.
- **A fast-forward to the copy puts it into the branch's history.** Move to its parent, then write its tree.
- **During a rebase `HEAD` lacks the commits that weren't replayed yet,** and during a merge the other side is only in `MERGE_HEAD`.
- **`push.followTags` sends local tags along.** Pass `--no-follow-tags`.
- **`git status` rewrites the index.** Compare its bytes before you run one, or use `--no-optional-locks`.
- **`--no-verify` skips the upload of Git LFS,** so such a file can't be restored elsewhere.
