---
kind: gotcha
paths: [skills/spec/tools/publish/**]
seen-in: [safe-to-close]
created: 2026-11-28T19:55:54-08:00
---

# `git log --name-only` lists no files for a merge commit: diff against the tip to see what a merge changed

`git log --name-only <range>` prints nothing for a merge commit unless you pass `-m`. So `codeOnDefaultBranch`
(`publish/push.ts:90-95`) can't see a code file changed in a merge, including an edit made while resolving it. To guard
what a merge would put on main, use `git diff --name-only <pinned origin tip> HEAD`, or `git log -m --first-parent
--name-only`.

Probed 2026-11-28 (safe-to-close review): in a fresh repo, a merge of a branch that added `f` printed only the subject
with `--name-only`, and listed `f` with `-m --first-parent`.
