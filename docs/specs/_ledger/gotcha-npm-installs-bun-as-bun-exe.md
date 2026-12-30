---
kind: gotcha
paths: [skills/spec/tools/tests/skill-hook-wiring.test.ts, docs/specs/_playbook/gates.md]
created: 2026-12-30T12:00:00+00:00
seen-in: [workflow-procedures]
---

# After `npm install -g bun` the real program is called `bun.exe`, also on Linux

`bun` on the path is a link to it, so `dirname(process.execPath)` holds no `bun`. A test that builds its `PATH` from that folder finds none, and the skill's command then prints nothing. `skill-hook-wiring.test.ts` fails that way on a cloud machine, and `bun run verify` stops there when a guide changed. Copy the program to a folder as `bun`, put that folder first on `PATH` and run the check again.
