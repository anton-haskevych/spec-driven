---
kind: gotcha
applies-to: [general]
created: 2026-12-23T01:44:08-08:00
---

# Every test that pushes a claim or a board change now opens a hub

`tests/hub-home.ts` is a preload in `bunfig.toml` and points `SPEC_HUB` to a temporary folder. `Bun.spawn` without `env` doesn't pass it on, because it uses the environment bun started with. On December 23 such a child wrote three fake claims into the real `~/.spec-driven/hub.sqlite`. Since phase 12aa a child from a checkout gets the hub of that checkout instead. One that has to share a hub with its test still needs `SPEC_HUB` in its environment.
