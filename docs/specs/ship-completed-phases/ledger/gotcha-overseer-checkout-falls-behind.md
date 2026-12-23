---
kind: gotcha
applies-to: [phase 1, 4]
created: 2026-12-22T18:41:00-08:00
---

# The overseer's checkout falls behind origin as soon as the crew starts

`crew start` lands a commit on the default branch for a plan it has to join, and workers publish docs there. A plan
revision that adds a phase file commits on the overseer's checkout, so it refuses until `sync-main` ran, and the preview
has to be made again after it. A Codex overseer may run `sync-main` since phase 1. Phase 4 meets the same thing when it
restores the next destination.
