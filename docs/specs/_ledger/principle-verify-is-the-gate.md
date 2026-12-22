---
kind: principle
paths: [skills/**, scripts/**]
seen-in: [dead-workers-never-block]
created: 2026-12-21T23:07:55-08:00
---

# `bun run verify` passes, then ship: no extra test runs

Run `bun run verify` once on the final code, then commit, push and hand off. Run a real Git test only when the phase names it.

Why: on December 21, 2026 a phase 1 worker spent about two hours on 29 `*.git.test.ts` files nobody had asked for. Several failures came only from the loaded machine, and chasing those took more time. The gates already kept these files out of the routine checks, so `bun test` now also refuses more than three of them at once.
