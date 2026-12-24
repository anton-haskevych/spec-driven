---
kind: gotcha
paths: [skills/spec/tools/tests/**, scripts/**]
created: 2026-12-23T22:21:43-08:00
seen-in: [cloud-workers]
---

# `Bun.Glob` finds nothing when an alternative in braces holds a slash

`new Bun.Glob("{crew,commands/crew}/**/*.ts")` matches no file at all, also none of `crew/`, and says nothing. Use one glob per
folder. `{claims,crew}/**` without a slash works.

A test that reads source files then passes on an empty list. Say how many files it must have read
(`host-decisions.test.ts` does), Bun 1.5.0, seen 2026-12-24.
