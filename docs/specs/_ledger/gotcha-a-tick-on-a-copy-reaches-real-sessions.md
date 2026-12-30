---
kind: gotcha
paths: [skills/spec/tools/commands/crew/**, skills/spec/tools/crew/**]
created: 2026-12-30T01:17:40-08:00
seen-in: [local-first-commands]
---

# A crew tick on a copy of the hub still stops real workers: refuse `claude` before you measure one

A copy of `hub.sqlite` names the real sessions. A tick on it, with `--no-launch` too, ran `claude stop` and `claude rm` for a worker
that had ended by then. `core/off-limits.ts` refuses only pushes and removed folders. A test harness had replaced `claude` by
`false`, so nothing happened.

- Wrap `Bun.spawn` and `Bun.spawnSync` in a preload that lets reads through (`git` without push and worktree changes, `ps`, `gh` reads) and notes what it refused.
- Pause the crews of Codex overseers in the copy. Their messages go through a socket and not a program.
- `crew wait` keeps its lock in the clone and not in the hub, so it says `already waiting` while the real overseer waits. Measure `waitLoop` with `watchCrew` instead.
