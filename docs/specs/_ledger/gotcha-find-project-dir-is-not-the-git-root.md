---
kind: gotcha
paths: [skills/spec/tools/core/spec-folders.ts, skills/spec/tools/hooks/**]
created: 2026-11-28T21:11:58-08:00
seen-in: [safe-to-close]
---

# `findProjectDir` is not git's root: run git and read porcelain paths against `gitRoot`

`findProjectDir` returns the outermost folder holding `docs/specs`, and falls back to its start folder outside a spec
tree or a repo. Git prints status and log paths relative to the repository root, so pathspecs made relative to
`findProjectDir` can miss in a repo whose specs sit in a subproject, and in a non-repo the fallback hides that there is
no repository at all. For anything that hands paths to git, use `gitRoot(start)` (`core/spec-folders.ts`), which is
undefined outside a repository.

Found 2026-11-28 (safe-to-close phase 5 council): the Stop hook's first plan grouped written paths by
`findProjectDir` and needed a stderr match on "not a git repository", which breaks under a non-English git.
