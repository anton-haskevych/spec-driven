---
kind: principle
paths: [skills/spec/tools/close/**, skills/spec/tools/crew/close-out*.ts, skills/spec/tools/hooks/**]
seen-in: [safe-to-close]
created: 2026-11-28T20:44:03-08:00
---

# A gatherer whose facts can end in "safe" gets a fault-injection test

Record the calls of a safe run on a scripted runner, then rerun once per call with that call failing, and assert the
verdict is never safe (`tests/close-gather.test.ts`). Skip only calls whose failure falls back to something wider.

Why: today's helpers turn a failed read into "nothing there" (`commitsOnNoRemote` returned `undefined` for three
cases; `codeOnDefaultBranch` read a failed `git log` as "no code"). Per-case tests pass while the command says
"you can close". The loop also covers every gatherer added later. Use a fake that models the repo (what each ref holds),
not one that returns a fixed count; otherwise dropping an exclusion ref can't change the answer.
