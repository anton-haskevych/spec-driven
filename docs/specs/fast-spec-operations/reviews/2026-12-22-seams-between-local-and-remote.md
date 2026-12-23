---
date: 2026-12-22
spec-phase-at-review: 1 — Remove unused code and keep it out
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: seams-between-local-and-remote
---

# Review — seams-between-local-and-remote

*Source of record — do not edit. Actionable findings are applied to the spec and ledger by the review run itself.*

## Summary

The direction is right: one store per machine, one adapter to the hosts, one sync per project, rules as plain functions, and the old code deleted with its replacement. Nobody asked for a rethink. A council of five and five specialists all said fix, then proceed.

The weak places were the seams. What the remote confirmed and what we changed here shared one row. Several transitions had no text: ended to running again, no answer to landed, one person to the next, an older version to a newer one while work runs. The adapter lost steps that Codex recovery needs. And several existing pieces were described wrongly or not named. Phase 1 had one trap that no check would have caught.

## Forks put to the user

1. **Copy unsaved edits to public repositories too?** Private only (recommended), or everywhere. Anton: "just upload it everywhere".
2. **Is saying "continue" enough to take over the other person's phase?** Always ask, or enough unless they showed life in the last hour (recommended). Anton: yes, his word is enough.
3. **Should `overseer-continuity` wait for phase 5?** Recommended yes. Not answered, left open in the ledger, that spec untouched.

During the review Anton added a bug: Claude can't take over a crew that Codex started. Verified in code (`crew/overseer.ts:13`, `commands/crew/overseer.ts:111`) and planned as phase 2b, tasks 4.9 and 5.10.

## Resolved by the synthesizer

- Picking up from the latest work moved out of phase 10 into 2a, in the second release. It needs no hub.
- Phase 7 stays before 8. The overlay stays as `visibleDocuments`, read over the old queue until 8. Swapping the phases was the alternative.
- The replacement of a damaged hub stays, but small. Two reviewers doubted it, because it has never happened. Each phase adds the refill of its own tables.
- One commit per change, several per push. That made a separate table for sends unnecessary.
- `close-check` stays as the reading half of `finish`.
- Hub, simulator and crew move stay one release (C). A hub nobody uses would prove nothing alone.
- A clone is not moved while older workers run in it.
- `unsent` stores untyped arguments, because the types already live in the plan and card intents.
- Fixed seeds in `verify`, random ones in CI.

## Findings

V = checked in code or spec text by the synthesizer. I = follows from the text, not run.

### Consensus

| Finding | Severity | | Raised by | Applied in |
|---|---|---|---|---|
| `documents` mixes confirmed and local values | critical | V | Linus, SpaceX, data engineer | §1 rule 2 |
| Phase 7 drops the overlay a release before writes reach the hub | high | V | Linus, SpaceX, data engineer | §10, phase 7 |
| The adapter's `message` needs the hub and hook of later phases | high | V | Linus, SpaceX, DX | §2, phase 2 |
| `WorkerFacts` contains the claim, which no host knows | medium | V | Linus, SpaceX, DX | §2 |
| A Codex start can't be recovered without the saved thread id | high | V | SpaceX, code quality, integration | §2 `onIdentity` |
| Removing the bound host also removes caller identity and planning limits | medium | V | code quality, integration | §2 `CallerContext`, 2.3 |
| `min_writer` must stop later versions and running processes, the floor can't | high | V | SpaceX, data engineer, adversarial | §8, 5.9 |
| One stage per clone can't record two moves, and the list of clones is deleted in between | high | V | principal, integration | §8 `moves` |
| Claims have two homes in release D | medium | V | principal, integration | §10, phase 6 |
| Rows are shared by clones, pushes are not | medium | V | principal, adversarial | §3, `common_dir` |
| A renamed damaged file splits the hub, and more than unsent changes is lost | high | V | SpaceX, data engineer, adversarial, principal, prior art | §1 Rebuild |
| A late round overwrites newer facts | high | I | Linus, data engineer | §3 guards |
| Another machine's session can't be proven ended | high | V | Linus, data engineer, founder, adversarial | §3, §5 |
| A closed lid saves nothing | high | V | Linus, founder | §5 |
| No import directions, and the first table was incomplete | high | V | DX, code quality, principal | §1 table |
| `run-actions` had no owner, then too much in one file | medium | V | SpaceX, code quality | §7 |
| Simulator skipped by `verify`, too few crash points | high | V | DX, data engineer, Linus | §7, 4.8 |
| After an unanswered push it is unknown which changes landed | high | V | data engineer, adversarial | §3 step 4 |

### Unique insight

| Finding | Severity | | Raised by | Applied in |
|---|---|---|---|---|
| Startup refuses when a deleted file is on its list, with all checks green | critical | V | integration | phase 1, 1.7, ledger |
| A messaged or resumed worker runs without slot, target or folder | critical | V | adversarial | §1 rule 6 |
| Two people write one saved-edits ref | critical | V | adversarial | §5 |
| An open session giving its phase back can't become `ended` | high | V | integration | §1 rule 5 |
| Slot numbers are per run today, so the import collides | high | V | adversarial | §8 |
| Nothing sends the last change of a session that works alone | high | V | principal | §3 |
| "Nothing was taken" can be false | high | V | adversarial | §3 |
| Closing a terminal gives a claim away with work in the folder | high | I | adversarial | §3 |
| Older workers are cut off by the move | medium | V | adversarial | §8 |
| `catchUp` can't move an open folder and hides it | high | V | prior art | phase 2a, ledger |
| Events by comparing documents can't name the author | high | V | prior art | §3 step 2 |
| `syncMain` also merges local document commits | medium | V | prior art | §3 step 5 |
| Document publishing has a second queue on markers phase 8 deletes | medium | V | prior art | §3 |
| `decisionScope` already knows what a spec waits for | medium | V | prior art | §4 |
| An empty private index makes Git read the whole repository | medium | I | prior art | §5 |
| `finish` in place of `close-check` ends sessions that go on | high | V | code quality | §6 |
| The two ways to write didn't cover needed writes | high | V | code quality | §1 rule 1 |
| Every reader of the floor file must go | medium | V | integration | §8 |
| A reopened Claude session hears news once | medium | V | integration | §4 |
| An uncertain message has no lookup | medium | V | integration | §2, `messages` |
| A tick whose commit was rewritten waits forever | medium | V | adversarial | §3 |
| One large file fails every saved copy | medium | I | adversarial | §5 |
| Phase 1's check would fail on an unused hub | medium | V | DX | phases 3, 4 |
| `AGENTS.md` becomes wrong | medium | V | DX | phases 3, 5, 8, PR checks |
| "Place" and "turn" each meant two things | low | V | DX | slot, lease |
| Unclear or untrue texts, silent takeovers and uploads | medium | V | founder | `design.md` |

### Superseded

- A table for sends (data engineer): replaced by one commit per change.
- Typed unsent kinds in `hub/` (DX): replaced by the existing intent types.
- Rebuilding workers from the host lists (original text): hosts don't know a worker's run or slot.

## Rejected or unverified

- **Ship the hub (phase 3) alone** (SpaceX): nothing would use it, so it would prove nothing.
- **Handover before news between sessions, the main folder before the crew move** (founder): most of the early value comes with 2a. The rest needs the hub.
- **Save rows with `VACUUM INTO` as a backup** (SpaceX): no damage has been seen.
- **Cost of a second hook process** (prior art): applied as one process per step, not measured.
- **Git refusing `branch -f` for an open branch**: documented Git behavior, not run here.
- **Exact numbers** (5 minutes, 20 MB, one hour, 14 days) are chosen, not measured.
