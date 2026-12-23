---
kind: gotcha
applies-to: [phase 8]
created: 2026-12-23T12:38:44-08:00
---

# `RECORD_LAYOUT` is the board's layout and a spec's

`meta.json` and each spec have a layout. `RECORD_LAYOUT` (4) is used for both, and a spec below it is upgraded from its files (`plan/upgrade-send.ts`). Raising it to stop older versions would send every spec through that upgrade.

Use a name of its own for the board, `BOARD_LAYOUT = 7`, above the per-spec 5 and 6. The upgrade itself has to stay: CRM's board still had four specs below 4 on December 23.
