---
kind: gotcha
applies-to: [phase 5+]
created: 2026-12-23T03:55:26-08:00
---

# A type that live code uses can't sit in a file nobody runs yet

New commands are built beside the old ones, so some files wait for their caller. When live code imports only a type from such a file, `codex-recovery-assets.test.ts` ("the import scan agrees with Bun's graph") fails, because the file has code that would never run. Knip complains about the same file's functions.

Put the type in a file that runs already, and list the waiting file in `knip.jsonc`. Take it out of the list when it gets its caller.
