# The rehearsal's scripts on the fixed code (2026-12-23)

The first rehearsal is in `.git/evidence/fast-spec-operations/move-rehearsal/release-4/` of the main checkout. The sandbox was built again from its scripts, from today's copies of the four real clones. Each script ran first on `6204b4a2`, before the fix, and then on this phase's code. The old changes and claims came from the real 2.101.0.

| Fault, script | Before | After |
|---|---|---|
| 1, `faults.zsh` A1, A2, E: a task, a phase and a split that had landed | made twice, 11b with the wrong tasks | `1 board change of the older version was on the board already.` Once on the board |
| 1, `lost-answers.zsh`: 13 kinds of changes, each landed once | not run | `13 board changes … were on the board already.` Every document is the same as before |
| 2, `faults.zsh` B: a claim nobody else sees | gone without a word | named. Until the remote answers it stays in files, and each command says so |
| 2, `beside-a-writer.zsh`: a claim that lands during the move | reported as only here (first rehearsal) | known, no line about it |
| 3, `together.zsh`: five commands at once | 16 false alarms | none |
| 4, `faults.zsh` G: two dropped changes of a closed session | told to nobody | the next reader hears both, with their content |
| 6, `faults.zsh` F: `session register` first | 11 left after 45 s | 0 left |
| 6, `killtest.sh`: killed at six points | worker names lost (first rehearsal) | the same as uninterrupted, names included. Killed between the import and the end, an empty `workspace.lock` stays, which stops only versions that are refused anyway |

The kill in the middle of reading the remote found one more fault. The dead reader's lease kept everybody waiting for up to 45 s, and the next command then quoted an old error. A lease of a process that is gone is taken over now (`sync/keep-current.ts`), and that point ends the same too.

Changes to the scripts:

- `faults.zsh` G: Taras works in a full clone and with the new version, because 2.101.0 refuses the shared one. B asks again after a minute, because a remote that failed is left alone that long.
- `beside-a-writer.zsh` claims phase 12. Phase 9 is held by a folder now.
- `offline-changes.zsh` ticks 8a.1 and 12.1, which are open today. `killtest.sh` compares from the board's tip in its save.
- The version that dies was not kept. It is a copy of 2.102.0 in which `old-files/claims-and-changes.ts`, `old-files/older-writers.ts`, `crew/move/old-folder.ts`, `claims/atomic-file.ts` and `workspaces/owner-record.ts` import `killfs.ts` instead of `node:fs`, and which calls `arm()` right before it stops older versions.

Not covered again: a real GitHub, Codex sessions, Linux.
