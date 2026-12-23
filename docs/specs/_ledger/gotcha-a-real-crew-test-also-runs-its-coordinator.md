---
kind: gotcha
paths: [skills/spec/tools/tests/crew-*git*.ts, skills/spec/tools/commands/crew/**, skills/spec/tools/crew/coordinator*.ts]
created: 2026-12-23T00:48:49-08:00
seen-in: [fast-spec-operations]
---

# A real Git crew test also runs the background coordinator, which ticks on its own

After the first tick the coordinator is a second process that runs the same tick whenever something changes. When the crew's own tick and the background one decide differently, the test passes or fails by timing. Make both decide the same, and assert only what holds after either.

The background tick has no session id of its own in its environment. Code that asks "is this owner in the other app?" by comparing with the caller's id got a different answer there. That made the parallel case of `crew-overseer-command.git.test.ts` fail about one time in five.
