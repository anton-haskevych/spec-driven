# Code map for session identity and handoffs

These are the planned edit points shared by the workflows. Each phase lists its additional files and fixtures. Update this map as edits land.

## Introduced by this spec

| File | Role | Phase |
| --- | --- | --- |
| `skills/spec/tools/board/session-evidence.ts` | Match claims, observations and recent reports for all displays | 5 |
| `skills/spec/tools/tests/board-display.test.ts` | Command agreement and crew eligibility | 5 |
| `skills/spec/tools/plan/ops/note-baseline.ts` | Which note an edit was made on | 1 |
| `skills/spec/tools/plan/record-note.ts` | The note command on the board | 1 |
| `skills/spec/tools/sync/note-stands.ts` | Whether somebody else was there since | 1 |
| `skills/spec/tools/record/displaced.ts` | Kept changes, reused by phase 3 | 1, 3 |
| `skills/spec/tools/plan/displaced-changes.ts` | Display retained changes and match corrections | 1, 3 |
| `skills/spec/tools/record/saved-author.ts` | Decode original writer and stamp without changing queue keys | 3 |
| `skills/spec/tools/record/replay.ts` | Shared admission for save, local display, delivery and import | 3 |
| `skills/spec/tools/tests/delayed-ticks.test.ts` | Recovery and branch callbacks through the production planner | 3 |
| `skills/spec/tools/sync/tick-commit.ts` | Check the refreshed holder before sending a queued commit | 2, 3 |
| `skills/spec/tools/tests/simulator/claim-ownership.test.ts` | Offline close, takeover, delivery and news | 2 |
| `skills/spec/tools/claims/request.ts` | Interpret personal claim instructions before worker admission | 4 |
| `skills/spec/tools/context/phase-work.ts` | Match phase authors and registrations | 4 |
| `skills/spec/tools/context/record-work.ts` | Recover original actions from bounded board history | 4 |
| `skills/spec/tools/tests/context-pickup.test.ts` | Equal IDs and saved copies in the execute pack | 4 |
| `skills/spec/tools/tests/claim-continuation.test.ts` | Compare pickup advice with actual claim decisions | 4 |

## Existing files touched

| File | Why we care | Ledger |
| --- | --- | --- |
| `skills/spec/handoff.md` | 1 · Recovery after a missing reply | |
| `skills/spec/tools/plan/record-writer.ts` | 1 · Note construction | |
| `skills/spec/tools/plan/ops/phase-state.ts` | 1 · Handoff comparison | |
| `skills/spec/tools/plan/plan-intents.ts` | 1 · Saved note decoder | |
| `skills/spec/tools/commands/crew/cloud-board.ts` | 1 · Cloud note writer | |
| `skills/spec/tools/crew/actions/deliver-cloud.ts` | 1 · Composition and retry | |
| `skills/spec/tools/old-files/landed.ts` | 1, 3 · Historical proof | |
| `skills/spec/tools/record/changes-here.ts` | 1, 3 · Local access | |
| `skills/spec/tools/record/save-change.ts` | 1, 3 · Atomic save | |
| `skills/spec/tools/record/next-group.ts` | 1, 3 · Replay decisions | |
| `skills/spec/tools/record/unsent.ts` | 1, 3 · Queue identity | |
| `skills/spec/tools/sync/send.ts` | 1, 3 · Retry and recovery | |
| `skills/spec/tools/hub/open.ts` | 1 · Recover writer compatibility | |
| `skills/spec/tools/hub/change.ts` | 1 · Commit writer transition | |
| `skills/spec/tools/commands/record.ts` | 1, 3 · Local recovery | |
| `skills/spec/tools/tests/codex-packaged-entry.git.test.ts` | 1 · Joined handoff | |
| `skills/spec/tools/sessions/phase-folders.ts` | 2 · Active and released work | |
| `skills/spec/tools/claims/claim-row.ts` | 2 · Compare a claim with its intended owner | `ledger/principle-identity-evidence.md` |
| `skills/spec/tools/sync/why-commits-wait.ts` | 2 · Branch sends and close readiness | |
| `skills/spec/tools/sessions/listeners.ts` | 2 · Retain the last known holder across context reads | |
| `skills/spec/tools/sync/give-back.ts` | 2 · Return after delivery | |
| `skills/spec/tools/sync/sender-ports.ts` | 2, 3 · Ownership and attribution | |
| `skills/spec/tools/plan/record-tick.ts` | 2, 3 · Author and holder | |
| `skills/spec/tools/plan/intents.ts` | 3 · Replay validation | |
| `skills/spec/tools/record/with-unsent.ts` | 3 · Identify edits that contributed to the visible board | `ledger/decision-recover-saved-work.md` |
| `skills/spec/tools/old-files/old-changes.ts` | 3 · Preserve supplied evidence before legacy inference | |
| `skills/spec/tools/old-files/claims-and-changes.ts` | 3 · Compare worker keys during migration | |
| `skills/spec/tools/commands/context.ts` | 4 · Pickup caller | |
| `skills/spec/tools/context/pick-up.ts` | 4 · Select documents and pin each holder's branch | |
| `skills/spec/tools/context/last-work.ts` | 4 · Advice for quiet, active and displaced sessions | |
| `skills/spec/tools/context/saved-edits.ts` | 4 · Separate turn activity from restore offers | |
| `skills/spec/tools/record/ref.ts` | 4 · Read earlier document versions together | |
| `skills/spec/tools/context/last-sign.ts` | 4 · Phase activity | |
| `skills/spec/tools/commands/claim.ts` | 4 · Personal instructions | |
| `skills/spec/tools/commands/take-claim.ts` | 4 · Check displacement and recent work before admission | |
| `skills/spec/tools/commands/claim-answers.ts` | 4 · Advice when only the claim age is known | |
| `skills/spec/tools/commands/crew/arriving-worker.ts` | 4 · Refuse personal choices before slot changes | |
| `skills/spec/tools/tests/handover.git.test.ts` | 4 · Branch and saved edits across two clones | |
| `skills/spec/tools/crew/assignment.ts` | 4 · Assigned worker | |
| `skills/spec/tools/commands/display-board.ts` | 5 · Reader composition | |
| `skills/spec/tools/commands/crew/worker-hosts.ts` | 5 · Runtime boundary | |
| `skills/spec/tools/board/runtime-board.ts` | 5 · Scope before filtering and share display evidence | |
| `skills/spec/tools/runtime/codex/worker-host.ts` | 5 · Partial loaded thread scans | |
| `skills/spec/tools/plan/revision/view.ts` | 5 · Group exact assignments | `ledger/gotcha-preview-assignment-rows.md` |
| `skills/spec/tools/board/rank.ts` | 5 · File overlap | |
| `skills/spec/tools/page/sessions.ts` | 5 · Page attribution | |
| `skills/spec/tools/page/load.ts` | 5 · JSON and refresh | |
| `skills/spec/tools/commands/crew.ts` | 5 · Crew display | |
| `skills/spec/tools/plan/revision/assignments.ts` | 5 · Assignment labels | |

## External references

- [Project architecture](../../../AGENTS.md)
