---
kind: gotcha
paths: [skills/spec/tools/tests/**]
seen-in: [ship-completed-phases]
created: 2026-12-22T21:40:54-08:00
---

# A crew fixture must answer `claude` in `runner` and in `asyncRunner`

A launch starts its worker with `claude --bg` through `asyncRunner`. When a fixture fakes `claude` only in `runner` and passes a real async runner, the test starts a real background session with bypassed permissions. Build one runner that answers `gh`, `ps` and `claude`, and derive the async one from it, as `tests/release-crew.ts` does.

In ship-completed-phases phase 4a the real `claude` ran this way. It refused only because the temporary folder was not trusted.
