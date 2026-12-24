---
kind: gotcha
paths: [skills/spec/tools/tests/**, bunfig.toml]
seen-in: [fast-spec-operations, cloud-workers]
created: 2026-12-23T02:58:51-08:00
---

# Run `bun test` from the repo root, with exact files

`bunfig.toml` at the root preloads the guard against wide Git runs and the temporary `SPEC_HUB`. From `skills/spec/tools` neither loads. With an empty file list `bun test` then runs the whole suite, real Git tests included. The guard also refused two folder arguments as a wide run, so name the files (`tests/simulator/*.test.ts`).

Seen on 2026-12-23: a run from the tools folder left a hub in a folder called `undefined`, and a `grep` that matched nothing started the full suite.
