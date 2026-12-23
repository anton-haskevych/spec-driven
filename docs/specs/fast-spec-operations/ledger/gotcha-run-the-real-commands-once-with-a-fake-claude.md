---
kind: gotcha
applies-to: [phase 5+]
created: 2026-12-23T05:13:54-08:00
---

# The coordinator and its ticks are only tried by real processes

No test starts `coordinator-main.ts`, because a test must not leave processes behind. Before a release run the real
`spec.ts` once in a throwaway folder: `HOME`, `SPEC_HUB` and `GIT_CONFIG_GLOBAL` point there, `claude` and `gh` are small
scripts on `PATH`, and the fake `claude --bg` starts a `sleep` and writes its job and session file.

A session file needs a living pid and its start time in UTC (`TZ=UTC ps -o lstart=`), or every command says "active root in
the selected checkout required". In-process tests of `crew tick` take the coordinator's turn first (`takeTurn`), or the
tick starts one for real.
