---
kind: decision
applies-to: [phase 7+]
created: 2026-12-29T23:50:52-08:00
---

# `Git` is the local one, and whoever goes out asks for more

`LocalGit.run(verb, words, options)` would have changed about 390 calls for their looks. Instead `Git.run` lists the words it takes. 55
places stopped compiling, and nearly all of them were those that go out.

- `remoteGit(git)` and `networkGit(git)` are the way out. They are functions, because a method on `Git` shows in no import. TypeScript lets a `Git` pass where any words are allowed, so no cast is needed, and nothing else stops that either. The lint rule counts the names.
- The rule also counts helpers that go out for their caller (`pinDefault`, `boardBase`, `askedTips` and others). A new one needs its name in `lint/one-way-out.ts`. That found 18 files that waited unlisted.
- "Local" says which words. A partial clone can still fetch a missing file. `localGit(runner)` is what forbids that, and it changes the environment, so it stays with the reads that need it.
- **Not covered:** words in a variable that go to a raw `Runner` without `"git"` in front of them.
- Constants such as `NO_DEFAULT_BRANCH` must not stand beside code that goes out, or each importer looks as if it did.
