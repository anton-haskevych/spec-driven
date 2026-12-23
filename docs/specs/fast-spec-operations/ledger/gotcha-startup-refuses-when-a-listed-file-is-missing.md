---
kind: gotcha
applies-to: [general, load-bearing]
created: 2026-12-22T16:24:35-08:00
---

# Deleting a file can stop Codex and crew starts while every check is green

`runtime/codex/candidate.ts` names over 100 files as text and refuses to start when one is missing. Changing Codex commands and automatic crew starts on Claude both go through it. Knip can't see text, and `verify` runs only edited tests when any were edited. After deleting files run `codex-candidate.test.ts` and `codex-recovery-assets.test.ts`.
