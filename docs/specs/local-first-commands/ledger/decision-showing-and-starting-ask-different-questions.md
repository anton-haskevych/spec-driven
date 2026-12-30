---
kind: decision
applies-to: [phase 4+]
created: 2026-12-29T21:50:44-08:00
---

# `live` decides a start, `isCurrent` is enough to show and to save

Commands no longer refresh first, so the board they read is often minutes or hours old. `live` (`record/read.ts`) stays "read in the last minute", and starts, deliveries and removals go by it. `isCurrent` says that the last look didn't fail. Use `isGoodToShow` and `isBaseGoodToShow` in whatever only shows or saves, or it calls itself offline and refuses on every quiet morning.

- **What a command needs** stands in `COMMANDS` (`dispatch.ts`) and `CREW_ACTIONS`. An assigned worker's `context` is `fresh`, because its startup check goes by `live`.
- **Age is told in one place,** `silenceLine` in `sync/bring-up-to-date.ts`, and only after a look that failed.
- **A look that dies stores no failure.** `lookDied` compares its lease with the last try, and the next command then waits for a round itself.
- **Settling is a process of its own** (`look-main.ts --settle`). A test that wants it calls `upkeep.settle()` after `refresh`.
- **Run tests from the repository's root.** From `skills/spec/tools` Bun finds no `bunfig.toml`, so nothing sets `SPEC_HUB`, and tests that call `openHub()` share one hub.
