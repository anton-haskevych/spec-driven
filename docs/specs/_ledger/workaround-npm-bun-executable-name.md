---
kind: workaround
paths: [skills/spec/tools/tests/skill-hook-wiring.test.ts]
created: 2026-12-26T16:15:17+00:00
seen-in: [one-board]
---

# Check for bun beside the npm executable when the review opening is missing

On Codex Cloud, npm installed Bun 1.5.0 as `bin/bun.exe` with a separate PATH link.
The isolated shell in the stdin test searches the directory of `process.execPath`
for `bun`. With no such file it silently skips context injection. The test failed
on the shared branch too. A local link named `bun` to the adjacent `bun.exe`
in the npm package fixed it without changing the test.
