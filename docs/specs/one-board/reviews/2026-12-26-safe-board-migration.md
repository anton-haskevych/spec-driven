---
date: 2026-12-26
spec-phase-at-review: "2 Every open spec has an open card"
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: safe-board-migration
---

# Review of safe board migration

*Immutable review snapshot. Use the spec and live plan for subsequent changes.*

## Summary

**Fix then proceed.** Keep one card model, the existing storage format and the five phases.
The highest risk is replacing an archive the default-branch reader cannot see. The second is
freezing a plan while losing work that the parser never gave to the comparison.

The simplicity, flight software, end user and developer experience (DX) council seats all
reported. Their first corrections went into the working copy before the specialist reviews.
All five specialists listed above returned reports with the same verdict. Three slots were
available at once. No role was missing.

Reviewed board v2, 0 of 5 complete. The status heading shows phase 1, but the ready set
starts with 2 and 3. Phase 1 waits for 3 to merge. No assignments, gates or pending questions
on the plan. The graph still has pipeline-review waiting on phase 4 and phase 4 waiting on
work-kinds phase 2 to merge. Checked the checkout at 3c204ff4 and the incoming workflow
guide change at 6eb3f687. No matching playbook or graduation candidate.

## Forks put to the user

None. The reports agree on the approach. The fixes preserve existing workflow, recovery,
privacy and scope. No implementation or migration ran during review.

## Resolved by the synthesizer

1. Keep queued edits and assign replacement numbers during delivery, when ownership of the number can be confirmed.
2. Use the pinned Git tree for archive occupancy and include revision history in the cached plan inputs. This avoids loading the contents of all closed files.
3. Connect the coverage repair in phase 1 after phase 2 and the merge of phase 3. Keep phases 2 and 3 independently buildable.
4. Keep public alias identities and share guide lookup. Human formatting and card sorting stay separate from stored values and crew selection.

## Findings

All 19 findings below are **verified** against the cited source or live plan. These are risks
in the proposed design. They do not assert that a migration already ran or that customer data
was lost. Code paths below are relative to `skills/spec/tools/` unless marked otherwise.
Specialist credits use Principal, Integration, Tester, Quality and Prior art.

| # | Severity and signal | Raised by | Evidence and correction |
|---|---|---|---|
| 1 | Critical · consensus | Integration, Tester, Quality, Prior art | `mainline/committed-files.ts:15–19,62–71` omits closed paths. `core/land-on-main.ts:49–67` can overwrite them. List occupied names at the pinned tip, reserve names in the batch and test a second collision on retry. |
| 2 | High · consensus | Simplicity, Flight, Prior art | `cards/backlog-card.ts:39–49` matches any source ref. Even identical masked quotes may come from different bytes. Require backlog origin and durable source version evidence. Keep doubtful legacy matches visible. |
| 3 | Critical · consensus | Simplicity, Flight, Principal, Quality, Prior art | `core/progress.ts:25–33` skips boxes, `plan/tidy.ts:18–29` strips edges and `plan/deliverables.ts:42–60` removes continuations. Compare all affected content with confirmed tasks and the original join. Preserve late waits, PR groups, evidence and attached instructions. |
| 4 | High · unique-insight | Prior art | The same read set omits `revision.json`. `plan/revision/history.ts:9–46` and `plan/join.ts:72–86` rely on it for IDs, order and retired work. Include history in fresh and incremental reads, invalidate the cache and stop on malformed history. |
| 5 | High · consensus | Tester, Prior art | `plan/join-copies.ts:10–17` and `workspaces/classify.ts:13–18` can skip a dirty tree at main. Reuse the forced scan and unknown-base handling in `plan/tidy-holders.ts:36–45` once per pass. |
| 6 | High · consensus | Principal, Integration, Tester, Quality | `commands/record-export.ts:41–55,77–89` removes the plan before the restored files are published. Respect `plan/read-plans.ts:41–55` and deliberate unjoins both before and after publication. |
| 7 | High · consensus | Simplicity, Flight, DX | `commands/card/send.ts:24–34`, `record/with-unsent.ts:9–17` and `record/next-group.ts:64–82` plan locally then again at origin. Prevent a guessed ID becoming a follow-up target. Recompute all affected specs after the edit, including competing coverage and invalid seeds. |
| 8 | High · consensus | Integration, Tester, Quality, Prior art | `plan/intents.ts:33–44` and `sync/sender-ports.ts:38–42` accept the old semantics. Use the writer handover in `record/save-change.ts:54–61` for affected saves. Test both directions and independent older writers. |
| 9 | High · consensus | Integration, Quality | Prep can add a card before its folder lands. `record/next-group.ts:64–78` drops ordinary refusals and `record/unsent.ts:59–62` tests only the record tip for board waits. Preserve order and retry missing facts on main alone. |
| 10 | High · consensus | Integration, Tester | `record/plan-writes.ts:21–29` caps normal edits at 50 ops. A close and 25 replacement pairs take 51. Allow the whole validated operation together without raising unrelated limits or silently dropping work. |
| 11 | High · consensus | Principal, Tester | `commands/spec-status.ts:9–19` has two homes. Repair coverage when a joined reopen lands and after file publication, including a concurrent covering card. |
| 12 | Medium · consensus | End user, DX | `cards/attention.ts:17–22` suggests closing each replacement if every phase finished. Point to the still-open spec for a generated last card and retain evidence rules for requests. |
| 13 | High · consensus | DX, Integration | `commands/join.ts:113` contains creation logic also used by `commands/plan.ts:88` and `commands/crew/spec-branch.ts:85`. Share it below commands. The new phase 1 integration needs phase 2 completion in the same PR, missing from v2. |
| 14 | High · consensus | End user, DX | `cards/backlog-card.ts:34–38` loses commitment, assignee and original slug. `page/plan-rows.ts:14–26` duplicates tags. Classify full cards once, search before folding and test capture through linked prep. |
| 15 | High · consensus | End user, Tester, Simplicity | `commands/list.ts:33–55` can exit on `plan/progress.ts:9–24` before files appear. Show unmatched files even when the board is unavailable, with unknown coverage clearly stated. Never reconstruct frozen progress. |
| 16 | Medium · unique-insight | Integration | `board/rank.ts:15–24` and `portfolio/order.ts:5–16` share the comparator. Apply the overdue p1 rule only to card ordering with a supplied day. |
| 17 | High · consensus | Principal, Integration, Quality, Prior art | At 6eb3f687, `context/overview.ts:31–39` derives a filename from the mode, while `runtime/codex/installation.ts:84–87` needs the original alias. Share guide selection across startup, packaging and parity. Update referenced guides on both hosts. |
| 18 | Medium · unique-insight | Quality | `tests/settings.test.ts:154–166` tests parsing. `playbook/settings.ts:80–114` probes the project folder for Git metadata. Test both real readers with a nested project, explicit and missing keys and no origin. |
| 19 | Medium · unique-insight | Prior art | `record/confirmed.ts:77–94`, `record/event-rules.ts:22–36` and `sessions/dropped-changes.ts:13–22` distinguish saved, landed and seen. Reuse confirmed events and delivery tracking for a bounded, once-only report after restart. |

## Rejected or unverified

No unverified findings. Retain “Added” in the capture text for continuity, with the folded
location when relevant. A separate word change to “Saved” adds little. Keep automatic repair
in phase 1 instead of making phase 2 depend on the phase 3 release. Do not widen the cached
reader to every archive body. The occupied paths alone answer the collision question.

The graph's file overlaps do not justify extra waits. Fast-tests phase 7 already delivered
the landing tests. Preserve the local table fallback from fast-reliable-commands and account
for the merged overview resolver from workflow-context. Coordinate the shared page and card
edits with work-kinds without changing another spec's sequence.
