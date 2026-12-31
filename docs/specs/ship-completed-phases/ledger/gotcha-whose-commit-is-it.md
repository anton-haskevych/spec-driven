---
kind: gotcha
applies-to: [phase 3+]
created: 2026-12-22T19:48:02-08:00
---

# A commit names its phase only through a closed task or a saved push

`crew/rules/branch-changes.ts` gives a change an owner in this order: a task closed with exactly that commit, then the push that brought it in, then its lane once the whole lane is done. Anything else is **reconcile**.

- A lane cut after another one landed shares its first-parent history. A gap in both can't be assigned until both lanes are done.
- A push entry keeps what the board knew then (`unfinished`, `beside`). Reading it from today's plan would let a split or a moved task rewrite whose work it was.
- `claim take`, `pr open`, `publish-docs` and a raw `git push` can move the branch without an entry. That is a gap, and nothing closes one by hand yet. The final PR of a finished spec never asks.
- A path is compared with what a merge into main would give, so docs already published there don't count, and a merge that leaves a file as on main, although a commit changed it, is named in the PR's description. It held the release until 2.139.1. A rename or a removal on purpose looks the same, and all four releases it stopped were false alarms.
