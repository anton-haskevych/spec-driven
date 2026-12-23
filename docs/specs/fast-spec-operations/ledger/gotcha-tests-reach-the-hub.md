---
kind: gotcha
applies-to: [general]
created: 2026-12-23T01:44:08-08:00
---

# Every test that pushes a claim or a board change now opens a hub

`tests/hub-home.ts` is a preload in `bunfig.toml` and points `SPEC_HUB` to a temporary folder. A process started with an environment of its own needs `SPEC_HUB` in it, otherwise it writes `~/.spec-driven`. The coordinator passes it on (`coordinatorEnv`). A trial run of this branch's tools needs it too.
