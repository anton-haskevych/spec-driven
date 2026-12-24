---
kind: gotcha
paths: [skills/spec/tools/codex.ts, skills/spec/tools/spec.ts, skills/spec/tools/runtime/codex/invocation.ts, scripts/**]
created: 2026-12-23T18:33:59-08:00
seen-in: [fast-spec-operations]
---

# `bun file.ts -- x` never shows the script its `--`

Bun takes a `--` that comes right after the file for itself, so `Bun.argv` holds only `x`. One that comes later stays. Don't build a command form that starts with `--`.

Seen on 2026-12-23: `codex.ts -- <command>` passed every unit test and failed in the first real process. The form is `codex.ts <command>` now, and `codex.ts spec "<request>" -- <command>` works because the `--` isn't first.
