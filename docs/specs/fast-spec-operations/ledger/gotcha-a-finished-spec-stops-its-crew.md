---
kind: gotcha
applies-to: [phase 11]
created: 2026-12-23T19:04:22-08:00
---

# A spec whose status is `done` is dropped by its crew, also before its PR is merged

`crew/scope.ts`, `crew/wait-board.ts` and `commands/crew/continue.ts` leave a spec with a finished status alone. `update.md` says `active` → `done` once every phase is done, which is before the final PR is opened. So whatever sets `done` by itself has to ask `phasesToShip` (`plan/delivery-history.ts`) first: nothing finished may still wait for a PR.

For a plan in files `phasesToShip` returns every phase, because nothing there says that a PR was merged. There the agent sets `done`.
