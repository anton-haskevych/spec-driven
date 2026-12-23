---
kind: gotcha
paths: [skills/spec/tools/tests/**, bunfig.toml]
created: 2026-12-23T01:46:19-08:00
seen-in: [fast-spec-operations]
---

# `Bun.spawn` without `env` uses the environment bun started with

A variable that a test or a preload sets on `process.env` doesn't reach a child started without `env`. Pass `env: { ...process.env }`, or rely only on what bun sets itself at the start, such as `NODE_ENV=test`.

Seen on Bun 1.5.0: the preload set `SPEC_HUB`, a racing claim test started its pushers without `env`, and they wrote fake claims into the real `~/.spec-driven/hub.sqlite`.
