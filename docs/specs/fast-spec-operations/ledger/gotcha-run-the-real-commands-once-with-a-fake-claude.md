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

`research/phase-5/fake-claude/setup.sh` builds that computer with a small spec of three phases, and says how to use it. On
December 23 it showed what no test had: `Routine scheduling is on` was printed after a refusal, and the last line is the one
an overseer goes by.

For a single session the file needs `startedAt`, `updatedAt` and `procStart` as `TZ=UTC LC_ALL=C ps -o lstart= -p <pid> | xargs`. When a session can't find itself in the list it concludes nothing about others, so nothing is ever released. A session also counts as just started for two minutes.
