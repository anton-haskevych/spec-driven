# PR Opening — Fast, Reliable Spec Operations

## Spec state

Fourteen code phases, eight PR groups. Each PR is one release.

- **PR A** · phase 1, unused code goes. May ship as two PRs, one per step.
- **PR B** · phases 2 and 2a, one adapter, and picking up from the latest work. Ends the missed wake-ups.
- **PR H** · phase 2b, either app can take over a paused crew. Depends on nothing and can ship first.
- **PR C** · phases 3 to 5, the hub with workers and slots. Restart all sessions after it.
- **PR D** · phases 6 and 7, sync and the fast board.
- **PR E** · phases 8 and 9, claims and plans in the hub, and news between sessions. Restart all sessions after it.
- **PR F** · phases 10 and 11, handing over and closing.
- **PR G** · phase 12, Codex shares everything. One release per feature.

PR A shipped as 2.97.33 on December 22. Claude runs it. **Codex is still on 2.97.32** and waits for Anton, see `docs/specs/_ledger/gotcha-changed-codex-hooks-stop-the-codex-install.md`. PR A edited real Git tests that were never run afterwards.

Publishing a plugin version is a separate step on Anton's word. The release note of C and E starts with the restart.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] `codex-hooks/hooks.json` is unchanged, or Anton has agreed how Codex gets the release.
- [ ] After adding or deleting an entry, hook or instruction file: `codex-candidate.test.ts` and `codex-recovery-assets.test.ts` pass.
- [ ] What `technical.md` §9 lists for the PR's phases is deleted, tests included. Knip is clean.
- [ ] The guidance in `skills/spec/` matches the new behavior and got no longer.
- [ ] `AGENTS.md` still describes where state lives and how writes work.
- [ ] PR C and E: the import ran on copies of this repo's and CRM's real state folders, and an older plugin version refuses to write afterwards.
