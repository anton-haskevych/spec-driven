# Phase 6 authoring preflight, 2026-12-26

## Findings that change the plan

Paths below start in skills/spec at b4609dd11.

- references/layout.md:101 already defines the five kinds. Its code sample at :125–130 puts a design gate on code. create.md:111 introduces a competing category. review.md:192 keeps release checks by edge alone and suggests dropping tasks and renaming a phase.
- tools/doctor/run.ts:57 and tools/doctor/file-check.ts:142 both call phaseGateIssues. tools/doctor/phase-gates.ts:17 returns before looking for a box when gate metadata is absent. tools/plan/state-source.ts:91–110 strips frontmatter and supplies live task lines for a joined phase.
- tools/context/packs.ts:43 points directly to execute.md:206. Keep that route working when changing the heading.
- SKILL.md (275), review.md (257) and references/templates.md (268) exceed 249 lines already. Trim before adding guidance. tools/tests/skill-wiring.test.ts has 233 lines.

## House rules and caller trace

SKILL.md:76–88 dispatches to create.md:109 and update.md:74–75. The board draft in references/templates.md:213 supplies work and why. tools/ready/work-waits.ts:23–32,70–88 checks edges and unused checks but can't decide if an answer matters. Keep that decision in the layout. Review delegates via references/specialists.md:19 and applies corrections at review.md:180. tools/plan/revision/approvals.ts:31–46 preserves direction and consumers. tools/plan/revision/transfer.ts:93,140 refuses stranded consumers or open work. Preserve the boundary between instructions, diagnostics and writing.

## Amendments

1. First test the actual links to the kind table in skill-wiring. Review and execute lack the link. Reuse Markdown navigation and exercise examples through draft parsing where possible.
2. Keep one rule for checks and realistic waits. Align archetypes, examples and approval placement. Test the doctor on explicit code in both plan sources, including a box with no metadata. Leave legacy defaults alone.
3. Use the integration architect for every phase and the synthesizer for routine corrections through protected revisions. Preserve questions, evidence and downstream waits. Test actual review inputs and inspect the revision operations.

## Defaults applied

Use explicit work: code to identify new code phases. No new writer or approval mechanism.

## Forks for you

None.
