# PR Opening — Dead workers never block

## Spec state

> Under 20 lines. The suggested PR split, then merge records. The board shows progress.

Six code phases, four PRs.

- **PR A** · phases 1 and 2, first release. Phase 2 must not ship without phase 1.
- **PR B** · phase 3, locks and cleanups.
- **PR C** · phases 4 and 5, settling and restarting.
- **PR D** · phase 6, deleting the old repairs.

Publishing a plugin version is a separate step on Anton's word. After each release, confirm the installed version on both hosts and one real crew that benefits from it. After PR C, the first tick should close PR A's babysitter 648333d1 in `reservations.json` by itself. Never edit that file by hand.

## Pre-PR checks

- [x] gate: pre-pr
- [x] The incident replays named in the PR's phases pass when run directly. `bun run verify` does not run Git tests.
- [x] The frozen 2.96.0 readers accept every file this PR writes.
- [x] PR A: the 40-row fixture gives 4 held and 36 not holding. PR C: of the 36, 34 landed and 2 unfinished.
- [x] Each changed reader's old check is gone, so no second answer to "still running?" remains.
- [x] `oversee-crew.md`, `native-entry.md` and `execute.md` match the new lines and holds.
- [ ] The release note says that workers on older versions do not follow the new refusal.
