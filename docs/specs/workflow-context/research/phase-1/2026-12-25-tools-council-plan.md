# Phase 1 code council, 2026-12-25

The change moves instructions shared by both hosts and must keep the right operation reachable without loading the catalog.
The package architect reviewed coherence and layers across entry, lookup and distribution.
The test engineer reviewed missed regressions, test cost and code smells.
The workflow maintainer reviewed reader decisions, names and long-term usability.
All three read the source independently before the phase, recon and preflight.

## Verdicts

| Question | Package architect | Test engineer | Workflow maintainer |
|---|---|---|---|
| Where to split | Markdown only, preserve warnings | Keep recovery in callers | Keep topic names and triggers |
| How to check reachability | Check index against files | Verify links reach intended operations | Cover every topic heading |
| First test | Union with normal selection | Include mixed edits and fixture exclusion | Absent path alone and mixed |

## Adopted

| What changes in the plan and where | Why |
|---|---|
| Start with the exact selection for an absent nested guide alone and beside an edited test. Keep normal selection, deduplicate and exclude fixtures. Include send wiring and run removal checks for asset changes. | All three, scripts/phase-tests.ts:7–16 and skill-send-wiring.test.ts:23–33. |
| Share guide discovery across checks. Exercise quoted scripts, later grouped phase actions, relative links and real GitHub anchors. | Test engineer and maintainer, SKILL.md:130–144, skill-startup.test.ts:8. |
| Keep one production manifest. Remove each topic file in the candidate copy. Compare indexed links with every topic heading and check specific operations from their callers. | All three, candidate.ts:15–35 and codex-candidate.test.ts:84–104. Valid links alone miss orphaned topics or a link to a different command. |
| Keep edit feedback, news, playbook precedence, exact-folder consent and batch doctor rules in the main guide. Link the retained-folder row in oversee-crew.md:174. Preserve the menu at SKILL.md:276 and local registration recovery. | Architect and maintainer, SKILL.md:123–152 and review.md:3,17. |
| Record startup bytes per host and job, including the review lead through registration. Distinguish the author branch and candidate verification. | All three, runtime/codex/entry.ts:12–22. |

## Not adopted, and why

No conflicting proposals. Use a library for GitHub slugs because Bun's built-in IDs differ on the existing Stage B anchor. No new dispatcher or runtime document parser.
