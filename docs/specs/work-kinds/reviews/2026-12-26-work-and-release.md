---
date: 2026-12-26
spec-phase-at-review: "1 Every phase says its kind"
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: work-and-release
---

# Review of work kinds and release evidence

*Immutable record of the review. Corrections belong in the plan and ledger.*

## Summary

**Fix then proceed.** Keep the five kinds. A tick, a merge and a release answer different questions. Make the first release safe for a plan joining the board, and ensure the last merge of a build can still be observed until release. Keep human work accessible after closure.

All four council seats returned (simplicity, flight software, end user, developer experience). The independent principal engineer, integration architect, adversarial tester, code quality reviewer and prior art reviewer all returned fix-then-proceed. Three concurrent helper slots required staggered starts within each panel. No reports missing. Council corrections went into the spec and board v4 before the specialists read it. The v4 preview for the remaining edits covers eleven task descriptions without changing assignments or approvals.

## Forks put to the user

None. No new deliverable, cross-spec transfer, disputed product decision or graduation candidate. Keep the agreed ten-minute fallback, deliberate manual confirmation, optional project configuration and evidence-based card closure.

## Resolved by the synthesizer

1. Put implicit order in A because joining persists it. Leave ranking in C.
2. Use the existing per-spec writer boundary only where older replay could change an obligation. New command names alone cannot stop a saved old tick.
3. Keep reserved tags. Reuse tag edits when they preserve the full request and use a separate queued command for atomic versioned or mixed edits.
4. Use repeatable guarded PR settlement for inferred facts. Recompute them at publication instead of queuing an unconditional result.
5. B owns release-aware closure. C consumes both A and B, so phase 4 waits for both merges. The existing CRM exclusions must be published before B can first write there. Phase 7 reads back their effect after installation.

## Findings

Verified means checked against source and the plan, not reproduced on a live board. Paths below are relative to `skills/spec/tools/` unless stated. Each row gives the correction and where the evidence lives.

| # | Severity and signal | Reported by | Evidence and correction |
|---|---|---|---|
| 1 | High, verified consensus | DX and all five specialists | `plan/ops/tick.ts:45–74` rejects a commit entering non-code work but accepts an old setup tick on unchanged code text. Protect both directions on conversion and move. Use `plan/docs/release-checks.ts:11–22` and `plan/state-source.ts:52–60` for incompatible older senders. Test a second machine and preserve failed work. |
| 2 | High, verified unique-insight | Integration | `plan/join-tasks.ts:19–36` matches text across copies. `plan/join.ts:116–136` also takes deployment from another copy. Import only compatible proof and report what remains in its tree. |
| 3 | High, verified consensus | DX, principal | `ready/ready-set.ts:35–49,75–80` and `plan/join.ts:70` can persist an incidental setup wait as an explicit edge. Share predecessor selection in A for linear and mixed plans. Preserve intentional edges. |
| 4 | High, verified consensus | Principal, tester, quality | `ready/refs.ts:14–17,42–59` requires deployment even on a named ask. New dependencies on work that never ships use completion. Diagnose old mismatches without granting fictitious credit. |
| 5 | Medium, verified consensus | All five specialists | `plan/revision/transfer.ts:77–121` rewrites refs. `plan/ops/change.ts:84–89,112–119` and `record/document.ts:18–25` retain omitted nested keys. Redirect reasons with their edges and delete obsolete keys explicitly. Verify stored results. |
| 6 | High, verified consensus | DX, integration | `plan/revision/approvals.ts:11–38` expects a later approval and all following tasks. Support a prerequisite design approval in the opposite direction. Preserve its question and consumers, answered history and release guards (`questions/gate.ts:17–29`, `plan/revision/transfer.ts:24–40`). |
| 7 | Medium, verified consensus | Integration, tester, quality, prior art | `cards/tags.ts:32–49`, `cards/load.ts:25–39`, `cards/intents.ts:26–44` and `cards/plans.ts:97–105` allow independent tag writes and reject unknown update fields on replay. Validate the final tags, handle mixed edits atomically and display conflicts without losing cards. Keep work-only cards in the list (`cards/list.ts:36–45`). |
| 8 | High, verified consensus | Simplicity, flight, tester, integration | `close/plan-facts.ts:39–45` can close at merge. `commands/finish.ts:85` routes through a field write checking only prior status (`plan/ops/field.ts:29–39`). Recheck all work at publication, protect pending releases from legacy closure, preserve deliberate terminal decisions and separate crew delivery from spec closure. |
| 9 | High, verified unique-insight | Quality | `plan/merge-proof.ts:72–85` may skip an all-ticked producer with no saved membership and only a deployment waiter. Include it while awaiting release. Keep timing and containment proof. |
| 10 | High, verified unique-insight | Flight | `pr/gh.ts:21–24,37–44,57–59` caps results and lacks the later head. `pr/gh-records.ts:65–71` filters malformed rows. `plan/pr-observed.ts:25–26` stores a day. Require complete successful reads, precise merge time for the empty case and proven workflow identity and ancestry for recovery. |
| 11 | High, verified consensus | Integration, prior art | `skills/spec/babysit.md:154–161` and `commands/phase/deployed.ts:13–18` can credit a whole phase for one gate. Retain proof for the contributing merge. Only full coverage or explicit confirmation of the whole current release permits the date. |
| 12 | High, verified consensus | Flight, quality, prior art | `sync/keep-current.ts:123–152` runs settlement after a writable refresh. Bound and rotate work, show deferrals and revalidate on the current tip. Reuse `plan/record-seen-prs.ts:22–39` and `record/write.ts:35–60` for idempotent retries. |
| 13 | High, verified consensus | Simplicity, flight, end user | B could ship before A and before CRM’s manual paths existed. `playbook/settings.ts:186–190` ignores paths alone in older releases with a doctor warning. Stage the existing setup before B, check it on a copy, verify after installation. C waits for B’s actual closure logic. |
| 14 | High, verified unique-insight | Simplicity | `plan/record-tick.ts:35–45` expects ordinary code to have a commit. `plan/delivery-history.ts:20–31` already excludes gates. Require positive evidence of a check. Missing SHA alone cannot waive merge coverage. |
| 15 | Medium, verified unique-insight | End user | `board/lanes.ts:47–53,79` and `board/focus.ts:103–106` filter finished specs. Keep residual work reachable after closure. Replace the contradictory no-blockers heading and distinguish awaiting manual release, activation, interactive design and crew work. |
| 16 | Medium, verified consensus | DX, lead | The original code map was empty. Record key callers, shared files and the new instruction locations on origin at `0e4671a3`. The observed workflow-context overlap concerns the phase 6 specialist prompt. Phase 3 does not edit that prompt. No dependency on another spec is needed. |

## Rejected or unverified

- Superseded within finding 12. The council proposed checking automatic marks again on queued replay. Direct settlement rechecks on every tip and retries from evidence without an offline completion overlay. Human edits still require replay checks.
- Within finding 7, the old tag intent alone loses the version condition on mixed edits. Reuse the planner without weakening that condition.
- The predicted file size overrun in finding 12 is unverified. The current entry already handles synchronization and catches settlement exceptions. Keep coordination separate for clarity and observable failures. No unrelated refactor.
- No claim of an observed production failure. The historical CRM counts are research inputs. This review neither changed CRM nor ran release checks against it.
