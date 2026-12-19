---
kind: decision
applies-to: [phase 6, 8]
created: 2026-12-18T16:50:27-08:00
---

# Use Bun 1.5.0 for contributor checks

Anton requested Bun test, check and lint. The F branch uses the native commands and keeps the Git-free suite under `bun run test:fast`. Install with `bun install --frozen-lockfile` in each fresh checkout. The playbook and CI name the gates.

`bunfig.fast.toml` excludes Git tests and fixtures. The preload checks test debt. Its Bun parent owns the Git log because a child can exit before test teardown. CI still compares the proposed lock with the event target. Changed-file tests are optional feedback and can miss installed and dynamic paths.

The version helper is now `bun scripts/version.ts`. Its bytes are part of the shipped candidate. Keep copied fixtures and live checks on a stable revision throughout any test that verifies both installations.
