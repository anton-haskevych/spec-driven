---
kind: gotcha
paths: [lint/one-way-out.ts, bunfig.toml, skills/spec/tools/tests/lint-boundaries.test.ts]
created: 2026-12-29T20:24:29-08:00
seen-in: [local-first-commands]
---

# A Bun lint plugin costs its start, and it knows `fetch` as a declared name

With Bun 1.5.0 a plugin adds about 0.4 s to every `bun lint` that starts, and next to nothing per file. So put many cases into
one run in a test. One edited file still takes about 50 ms without types.
A global such as `fetch` is a variable without definitions in the outermost scope. It is not in `scope.through`, as a guide for
ESLint would have it. Look for a scope whose variable has `defs`.
A project that is built from `bunfig.toml` needs the plugin and what it imports: use `tests/lint-config.ts`.
