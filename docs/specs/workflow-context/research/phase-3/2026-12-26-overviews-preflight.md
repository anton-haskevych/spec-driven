# Phase 3 preflight, 26 December 2026

## Findings that change the plan

- A raw context call cannot validate the new job. Tools/commands/context.ts:54,92 returns no review pack. Tools/runtime/codex/personas.ts:25–38 warns during prep and refuses during review. A prep list cannot stand in for review admission. Prefix the resolved job once when its inputs are missing, before registration. The sender exception comes first.
- Scripts/phase-tests.ts:25–32 selects wiring and parity for all guide changes, startup only for some. Put opening checks that must catch a review-only edit in wiring or parity. Keep the Stage B checks in startup.
- Review.md:15–19,24 mentions registration twice. Clarify the single registration. Preserve later detailed instructions where removing the old introduction would lose them.

## Principles against the entry paths

Clean code and architecture favor the existing ownership split. SKILL.md:202–232 decides intent, native-entry.md:9–26 explains how Codex asks, and each mode owns its steps. An alias adds no new policy. The grammar in tools/context/request.ts:9 already enumerates the set. Avoid a second production registry. No domain model change. Existing detailed checks still serve their callers, but a nonempty file assertion alone (tools/tests/workflow-parity.test.ts:60–62) cannot protect a partial read.

## Amendments

1. Start with a review opening test in skill-wiring. Protect the actual paragraphs separately from existing detail checks. Extend parity over the live mode set. Keep the phase 5 runtime extractor out of this change.
2. Exercise the real Codex destination through the current entry fixture using valid and broken project overrides. Inspect the guide routes separately since a test invoking the destination cannot prove a reader chose it.
3. Preserve phase closure versus handoff and the sender versus reviewer. Keep the existing PR action and field resolution work in phase 4.

## Defaults applied

Use one shared transition rule and host-specific invocation examples. Test key order and boundaries without freezing entire paragraphs.

## Forks for you

None.
