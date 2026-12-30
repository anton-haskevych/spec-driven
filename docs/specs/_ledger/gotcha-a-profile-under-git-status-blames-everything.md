---
kind: gotcha
paths: [skills/spec/tools/**]
created: 2026-12-29T23:13:55-08:00
seen-in: [local-first-commands]
---

# A profile taken while `git status` runs blames everything else: list the programs a command starts first

`git status` uses all cores. While two or three of them ran beside `list` and `plan show`, every step of the command took two to ten
times as long. The profile named SQL (380 ms, alone 30), `Intl` objects (60 ms, alone 1) and unread documents (400 ms, alone
nothing). It also books waiting for a process on whatever JavaScript ran last: `gh` stood under `stringField`.

- First print every program with its start and length, by wrapping `Bun.spawn` and `Bun.spawnSync` in a preload.
- Then switch each idea on and off, and compare medians of runs that take turns. Two fixes that a council had put at 700 ms were
  worth 50 and 0, and were taken out again.
- One thread (`core.preloadIndex=false`) uses a tenth of the CPU, but a folder that nobody read for a while then takes 1 to 3 s.
