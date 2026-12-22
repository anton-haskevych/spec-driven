# PR Opening — Fast, Reliable Spec Operations

## Spec state

Twelve code phases, seven PR groups. Each PR is one release.

- **PR A** · phase 1, unused code goes. May ship as two PRs, one per step.
- **PR B** · phase 2, one adapter. Ends the missed wake-ups.
- **PR C** · phases 3 to 5, the hub with workers and places. Restart all sessions after it.
- **PR D** · phases 6 and 7, sync and the fast board.
- **PR E** · phases 8 and 9, claims and plans in the hub, and news between sessions. Restart all sessions after it.
- **PR F** · phases 10 and 11, handing over and closing.
- **PR G** · phase 12, Codex shares everything. One release per feature.

Publishing a plugin version is a separate step on Anton's word. The release note of C and E starts with the restart.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] What `technical.md` §9 lists for the PR's phases is deleted, tests included. Knip is clean.
- [ ] The guidance in `skills/spec/` matches the new behavior and got no longer.
- [ ] PR C and E: the import ran on copies of this repo's and CRM's real state folders, and an older plugin version refuses to write afterwards.
