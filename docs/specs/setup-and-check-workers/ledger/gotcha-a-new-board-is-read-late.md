---
kind: gotcha
applies-to: [phase 5, 6, 7]
created: 2026-12-30T12:08:00+00:00
---

# In a test project, bring the hub up to date after the first `join`

A worker that joins the first spec of a new project and then claims its phase is refused with `the board plan for <spec> is unavailable`, for about a minute. The hub looked at origin just before the join and takes that look as fresh. A crew never meets this, because its spec is on the board before its first worker starts. A throwaway project has to do the same: join, `bringUpToDate(project, undefined, { after: Date.now() })`, then start the worker (`scripts/agent-test/restarts.ts`).

A worker also stops when `design.md`, `technical.md` or `ledger/INDEX.md` is missing, so a small spec needs them too.
