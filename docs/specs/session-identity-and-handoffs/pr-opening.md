# PR opening for session identity and handoffs

## Spec state

Five code phases and one task phase. **PR A is the first release and contains phase 1 only.** Cut `feat/session-identity-and-handoffs-pr-a` from main. In a named crew, specify `--ship-alone A` at first start and read back that layout before launching. Keep A independent of every later change.

A owns only note attribution, safe save/update/clear, repeat clear, protection on retry and required compatibility. Use a supported worker capable of finishing on the current installation. A branch build cannot change the plugin its own worker runs. Never waive a refused handoff.

**After PR A merges**, the release owner follows [1a](phases/phase-1a-installed-recovery.md) outside the PR. Verify the authorized installed release and normal Codex handoff recovery with the original owner. Only after both checks pass and deployment is confirmed, mark **phase 1** deployed on the board and read it back. Keep it unmarked while either result is uncertain. Cloud work waits solely for deployed **1**.

Refresh later work from A on main. In a named crew, B (2 then 3), C (4) and D (5) feed the remaining spec branch and its final PR. With separate PRs, land B before C and use the integrated phase 2 changes. D can ship separately after A. One version bump per shipping PR. Keep PR and merge evidence on the board.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] A only. Exercise the packaged Codex command on a disposable joined phase through normal handoff. Check the persisted note, repeat clear, successor race, pending sends and claim state. Extend `skills/spec/tools/tests/codex-packaged-entry.git.test.ts` for the joined case and run that file once. Credit the phase run.
