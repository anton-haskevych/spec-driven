---
kind: workaround
paths: [skills/spec/tools/tests/skill-hook-wiring.test.ts]
seen-in: [one-board]
created: 2026-12-26T15:21:37+00:00
---

# The isolated stdin test needs bun beside the executable

On Codex Cloud, npm installed Bun 1.5.0 as `bun.exe` with the `bun` link in another directory.
The stdin test puts the directory of `process.execPath` on a short PATH. The hook silently
takes its no-Bun path, so the opening is missing. When that directory holds only `bun.exe`,
a sibling `bun` symlink to it restores the test without changing the plugin.
