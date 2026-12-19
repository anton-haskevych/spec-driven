---
kind: decision
applies-to: [phase 6, 8]
created: 2026-12-18T16:50:27-08:00
---

# Use Bun 1.5.0 for contributor checks

Anton requested Bun test, check and lint. The F branch uses the native commands and keeps the Git-free suite under `bun run test:fast`. Install with `bun install --frozen-lockfile` in each fresh checkout. The playbook and CI name the gates.

`bunfig.fast.toml` excludes Git tests and fixtures. The preload checks test debt. Its Bun parent owns the Git log because a child can exit before test teardown. CI still compares the proposed lock with the event target. Changed-file tests are optional feedback and can miss installed and dynamic paths.

The version helper is now `bun scripts/version.ts`. Its bytes are part of the shipped candidate. Keep copied fixtures and live checks on a stable revision throughout any test that verifies both installations.

The project hooks share development-only syntax checks with the suite. Keep them in this checkout's settings. The ordinary Codex path can have no pilot registration, and packaged hooks must work without development dependencies. Never rely on editor trust for enforcement. See [phase 8 measurements and host limits](../research/phase-8/2026-12-18-8.5-measurements.md).

An unsuccessful import walk can be reused only after exhausting its queue and only while the canonical target set stays the same. Check direct target membership even for a known leaf. CI needs the full target skills tree only for first adoption. The candidate always gets a full scan.
