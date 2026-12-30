---
date: 2026-12-29
spec-phase-at-review: "1 Preserve the requested result"
agents: [principal-engineer, integration-architect, adversarial-tester, code-quality-reviewer, prior-art-reviewer]
slug: preserving-decisions
---

# Review of decision preservation

*Source of record — do not edit. Actionable findings are applied to the spec and ledger by the review run itself.*

## Summary

**Fix then proceed.** A task label can survive the loss of the very reason to do the work. It can also disappear when two individually safe edits meet. Keep authors responsible for intent, tools for explicit coverage and the integration architect for assessing what another worker could reasonably conclude.

The four council seats reported first. Simplicity (Linus Torvalds lens), reliability (flight software), founder and developer experience (DX) informed the first corrections. After a clean check on the six edited documents, the lead refreshed status, graph, lessons, readiness and the overview plus every phase at board v1. All five specialists above independently returned fix-then-proceed reports. Three helper slots required staggered starts in both rounds. No reports were missing.

The initial spec matched origin. Code references below use published `635d173d6`, relative to `skills/spec/`. The checkout includes unpublished prototype `99c7ce661`. Its work-kind guidance and validation are examples, not the published baseline. These are verified design risks and acceptance cases. No feature was implemented or live worker behavior exercised here.

All 19 tasks (1.1–1.4, 2.1–2.4, 3.1–3.3, 4.1–4.4, 5.1–5.4) deliver tested repository changes. Each phase has one code result. There are no pending approvals, questions, assignments or external prerequisite specs. Phase 4 needs the merged coverage rule from 1. Phases 3, 4 and 5 need the merged authoring example and fixture from 2. No extra release wait or work-kind change is warranted. Readiness predicted review first, then independent starts for 1 and 2. The five workflow-procedures releases are already on main (#196–200). Cross-spec file references remain coordination hints (`tools/ready/ready-set.ts:58–67`). Recheck current overlaps with local-first-commands at revision and launch.

## Forks put to the user

None. No change to requested results, permissions, release grouping or other plans. No graduation candidates.

## Resolved by the synthesizer

- Retain the narrow refusal for newly lost coverage. A prior author check cannot observe the combined effect of concurrent removals.
- Reuse design for a requested recommendation, and use an explicitly authorized fictional test change for the crew exercise.
- Keep recovery inside the existing phase budget and use the selected document source for missing detail.
- Protect a collision before it can appear in a receiving plan. Use the appropriate writer for each plan home.
- Keep active holders informed through existing assignment and instruction channels. A relay cannot confer approval.

## Findings

1. **High · consensus · verified · simplicity, reliability, prior-art reviewer.** A preview alone misses two independent removals of the last two references. Board saves and sends re-evaluate different task sets (`tools/plan/revision/save.ts:64–65`, `save-here.ts:51–73`, `saved-revision.ts:31–61`, `tools/plan/ops/change.ts:38–55`). Apply one pure rule at save and replay using per-spec IDs. Keep old operations readable and displaced changes recoverable. Extend the offline test in `tools/tests/plan-revision-saved.test.ts:64–86`. Record why diagnostics alone cannot protect the combined result.

2. **High · unique-insight · verified · principal engineer.** Missing before and after replay can mean a promised repair vanished. A concurrent completion skips a rewording while a dependency edit survives (`tools/plan/revision/steps.ts:24–40,62–76`). Retain which IDs the reviewed operation newly covered. Require that coverage in the effective result without blocking other old gaps.

3. **High · unique-insight · verified · adversarial tester.** A worktree may predate a published declaration. The preview reads its folder while the board can be newer (`tools/plan/revision/preview.ts:37–55`, `tools/commands/phase/context.ts:20–30`). Use known published documents and intentional local changes, following `tools/plan/upgrade-send.ts:30–37`. Test an old checkout and a guide-only change separately. Do not infer a scope cut from absence.

4. **Medium · consensus · verified · reliability, DX, adversarial tester.** Authors can write files directly. A post-write hook cannot roll them back (`create.md:17,158–168`, `tools/hooks/spec-file-check.ts:14–36`). Check assembled drafts before publication. A missing joined plan can fall back to files and a bad phase can be omitted (`tools/plan/state-source.ts:34–59`). Use existing source checks in full and scoped diagnostics (`tools/plan/read-plans.ts:40–60,175–178`, `tools/doctor/file-check.ts:92–106`). Report unavailable coverage separately.

5. **High · consensus · verified · simplicity, integration architect, adversarial tester, code-quality reviewer.** Transfer copies text and retirement checks exact disposition (`tools/plan/revision/transfer.ts:52–61,134–151`). An unrelated destination D1 can gain false coverage before a later relabel. Resolve collisions before landing. A separate board task edit retains its wording condition, a queued batch removes it (`tools/plan/plan-intents.ts:233–238`, `tools/plan/revision/save-here.ts:77–83`). A file revision updates identity history while a plain file edit can lose origin (`tools/plan/revision/files.ts:29–35`, `history.ts:36–49`, `tools/phases/task.ts:33–36`). Exercise concurrent edits, completion, interruption and reread.

6. **High · unique-insight · verified · DX.** The example with a downstream consumer masks a requested standalone evaluation. Unused checks are rejected (`references/phases.md:19–23`, `tools/ready/work-waits.ts:70–88`, `tools/plan/saved-new-plan.ts:56–60`). Explain the design result and test it beside a routine unused check. Keep all real approval requirements.

7. **High · consensus · verified · principal engineer, integration architect.** The first publish can lose information before a later reader has a chance to preserve it. The spin-off sends the seed first (`references/spin-off.md:7–11,26–37`). A saved brief may predate all research, and create replaces its stub (`prep.md:36,111–115,143–149`, `create.md:27–35,160`). Carry shareable constraints through the existing seed and stub, reload them and test an interrupted prep without a card.

8. **Medium · consensus · verified · integration architect, adversarial tester.** Plan version alone identifies neither prose nor a stable file task set (`tools/plan/revision/view.ts:53–84`, `tools/phases/task.ts:26–36`). Capture the effective entries and required supplements with the tasks. Recheck changed inputs before acting on a finding. Exercise a same-version correction.

9. **High · consensus · verified · founder, principal engineer, integration architect, adversarial tester, prior-art reviewer.** A guidance-only change has no ordinary board news (`tools/sessions/board-now.ts:57–72`, `tools/commands/who-works-there.ts:10–33`). An older crew instruction can win over the new phase (`references/worker.md:27`). Follow the owner's scoped replacement and communication paths (`references/crew/notes.md:15–26`, `tools/crew/rules/instructions.ts:38–60`, `tools/crew/message-text.ts:38–44`). Exercise failed delivery, recovery and the next launch.

10. **High · unique-insight · verified · integration architect.** The cloud selector tries start, local and then other committed text. Its other sources can still come from the lane (`tools/commands/crew/cloud-steps.ts:138–155`, `tools/crew/phase-text.ts:20–32`, `tools/tests/phase-text.test.ts:21–36`). Check the real launch caller with divergent versions, a private fallback and merge-first work. Keep a useful shareable fallback and identify unresolved facts.

11. **Medium · consensus · verified · simplicity, reliability, DX, prior-art reviewer.** The one-sentence summary loses qualifiers. An additional unbounded excerpt competes with tasks and still misses later corrections (`tools/core/phase-entry.ts:67–71`, `tools/context/phase-block.ts:19–32`, `tools/context/text.ts:24–27`). Use a complete opening paragraph within the existing allocation and recover the selected full source when partial. Extend `tools/tests/context-limits.test.ts:6–40` to check actual content.

12. **High · unique-insight · verified · code-quality reviewer.** A context-only resume can later reuse the old pack despite identical status and a changed second sentence (`resume.md:96,126`, `tools/context/status-table.ts:45–53`). Refresh affected source content at authorization. Do not repeat placement or a claim.

13. **High · unique-insight · verified · code-quality reviewer.** A design comparison cannot reach a real crew brief (`tools/commands/crew/start-check.ts:87–92`, `launch-worker.ts:69,96–105,138–146`). Keep the refusal and use a separate eligible fictional code variant for route parity. Directly constructing a brief misses this boundary.

14. **Medium · unique-insight · verified · founder.** The original exercise prompted the worker about cost and stale evidence before measuring unaided reasoning. Ask an open question first. Score recovery separately and start the correction variant with the old rule.

15. **Low · unique-insight · verified · code-quality reviewer.** The published binding is shared in `tools/runtime/personas.ts:15–25,47–65`. Deliver worker criteria in the shared specialist prompt and check the override case in `tools/tests/codex-review.test.ts:33–48`. Keep coverage and rendering decisions out of host-specific code.

## Rejected or unverified

No unverified finding drives an edit. The risks above are inferences from verified caller behavior, not reports of production failures. For finding 1, author-only reconciliation cannot see another queued edit. For 5, a post-transfer repair window is unsafe. For 11, a second copy of the paragraph is unnecessary where full text already travels. For 13, changing crew eligibility would change the product to fit a test. These alternatives are superseded by the corrections above.
