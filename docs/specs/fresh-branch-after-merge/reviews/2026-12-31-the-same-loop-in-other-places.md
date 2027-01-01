---
date: 2026-12-31
spec-phase-at-review: 1 — A branch that has the merge is open for work (not started)
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: the-same-loop-in-other-places
---

# Review — the-same-loop-in-other-places

*Source of record — do not edit. Actionable findings are applied to the spec and ledger by the review run itself.*

## Summary

Fix, then proceed. All nine reports back the approach: same branch name, "merged" means the merge is missing, a join and a fast-forward. The first plan kept the old loop alive for cloud starts, claimed crew workers and a crew's shared branch, and it would have shown new work as merged between its two releases. All of that is corrected in the plan.

Council: Linus Torvalds, SpaceX flight software, a founder who runs agents, DX and test professional. All four reported. Specialists: all five reported. Nothing is missing.

Checks by the lead: code read for each finding marked verified, and read-only counts on a copy of this computer's hub.

## Forks put to the user

None.

## Resolved by the synthesizer

- One PR for all three phases instead of two. Two releases would leave a time in which finished work shows as merged. First I gave phase 3 a wait for the merge, then two specialists showed that the gap itself does the harm.
- Late ticks: credited by the background proof, not by Git in each reader. Replaces my own correction after the council, which passed Git evidence everywhere.
- `pullOf` changes its rule instead of getting a second function beside it. With two, a message could name another PR than the decision.
- The closed PR stays visible to closing, when it is newer than every merged one.
- "Restart" stays the word. The old `restartAt` is a reset and is renamed.
- Groups where an old phase can't be proven (2 of 15) keep today's refusal, which names a way out.

## Findings

| # | Finding | Signal | Severity | Status | Raised by | Applied |
|---|---|---|---|---|---|---|
| 1 | A cloud start on a merged branch is refused before the restart, and its push after it | consensus | high | verified | Linus, SpaceX, DX | technical §2, task 2.8, ledger |
| 2 | A crew's worker that has claimed never gets the restart, because it counts as assigned all run long | consensus | high | verified | integration, adversarial | technical §3, task 2.5, ledger |
| 3 | The day rule misses work of the merge day, compares a local day with a UTC day, and also decides landing, closing and the PR's text | consensus | high | verified | Linus, SpaceX, DX, founder | technical §4, task 3.1 |
| 4 | Two releases leave a gap in which new work shows as merged | consensus | high | verified | principal, integration (the missing wait: Linus, SpaceX, DX) | PR group A, ledger |
| 5 | The background already writes the proof. It only leaves out late ticks | unique-insight | high | verified | prior-art | technical §4, task 3.6, ledger |
| 6 | One required evidence argument would strand lane work at `crew continue` or flip old phases | unique-insight | high | verified | code-quality | Superseded by 5. The strict answer is kept and pinned by a test |
| 7 | A late tick loses "merged" once PR #2 opens, and #2 claims it | consensus | medium | verified | integration, adversarial | technical §4, task 3.6 |
| 8 | The guard for the shared branch is off after its merge is recorded | unique-insight | medium | guard verified, full sequence inferred | adversarial | technical §3, task 2.10, ledger |
| 9 | "Place the phase again" stays where no restart happens | consensus | medium | verified | principal, founder | technical §3, task 2.10 |
| 10 | The restart could fork from origin when another computer restarted first | consensus | medium | verified order, inferred outcome | Linus, SpaceX | technical §3 step 4, task 2.9 |
| 11 | New fetches after the occupants were read reopen a race | unique-insight | medium | verified | SpaceX | technical §3 step 2, task 2.3 |
| 12 | Nothing checked that main has the merge | unique-insight | medium | verified | SpaceX | technical §3 step 3, task 2.3 |
| 13 | `context/pick-up.ts` is another reader by name | consensus | medium | verified | principal, code-quality, adversarial | technical §2, task 2.11 |
| 14 | Closing has its own copy of the rule, and dropping only `code-after-merge` would say that new work is on main | consensus | medium | verified | prior-art, integration, code-quality, adversarial | technical §4, task 3.4 |
| 15 | `contains` and the commit makers would pull `crew/` into `core/` | consensus | medium | verified | principal, prior-art, code-quality, SpaceX, Linus | technical §1 and §3 |
| 16 | The join and the merge commit exist three times | consensus | medium | verified | Linus, prior-art | technical §3 |
| 17 | The stored lists drop rows whose warning should stay | consensus | medium | verified, no such row today | Linus, code-quality | technical §1 |
| 18 | No result type for the restart, and a new folder would hide it | unique-insight | medium | verified | code-quality | technical §3 |
| 19 | The restart has two parts around the occupants' check | unique-insight | medium | verified | code-quality | technical §3 |
| 20 | A refill has its folder already and should refuse before the claim | unique-insight | medium | verified | code-quality | technical §2 |
| 21 | The move should go through `advance` | unique-insight | low | verified | prior-art | technical §3 step 7 |
| 22 | `closedBranch` has a second caller that phase 1 didn't name | unique-insight | low | verified | integration | phase 1 |
| 23 | Missing tests: join, cloud start, landing, PR text, placing twice | consensus | medium | verified | DX, SpaceX, Linus | phase files |
| 24 | `restartAt` is a reset, and the code map was empty | unique-insight | low | verified | DX | technical §3, code map |
| 25 | The next PR's commit list still shows old commits | unique-insight | low | probed by the reviewer | Linus | design wording |
| 26 | Unsaved edits may be somebody else's, and a clash doesn't say who decides | unique-insight | low | verified in the design | founder | design line, phase 2 guidance |

## Rejected or unverified

- **Restarted folders are never pruned** (DX). True for a folder that got no later PR. The brief leaves old places alone. Listed under "Left out".
- **An ended session keeps its claim because of the restart commit** (DX). Inferred. The sender sends the branch after a turn of the session, so it can only last until then. No change.
- **A second PR for plans in files** (founder). Already left out on purpose, and there is no new reason.
- **List leftover commits in the next PR's text** (founder). Nobody asked for it, and the PR's diff shows them.
- **Always show "built" when unsure** (founder). Would relabel the 307 old phases that only the document calls shipped. The exact time removes most of the doubt.
- **Save the exact time on the PR document** (founder). The hub has it for 489 of 737, and a stored format stays as it is.
- **Other words, such as "workspace" and "shipped"** (founder). The tool uses these words everywhere, so they don't change in one place.
- **Record "shipped by PR #n" on old phases without a commit** (SpaceX). Would put an unproven claim into the proof.
- **Name the strict mode `old: "ask" | "trust"`** (code-quality). Superseded by finding 5.
- **`close/gather.ts` has no test** (DX). Not so: `close-gather.test.ts` runs it. It gets new cases.
