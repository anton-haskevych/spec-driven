## Findings that change the plan

The recovery starts at 19ba7e23. The earlier [trace](2026-12-29-observation-recon.md) predates 6.1 and 6.2. At this base commands/crew/preview-crew.ts:29 imports worker-observation. On de54cbae tests/module-boundaries.test.ts:68–74 still requires the old import and strips it. crew/worker-ports.ts:43 now supplies observation. Check the whole graph against actual launch and apply modules and remove the exception.

## Caller and ownership

At 19ba7e23 commands/plan.ts:49–56 feeds planReadiness. commands/crew/proposed-readiness.ts:23 rebuilds state without the explicit review evidence required at board/lanes.ts:142. tick-ports.ts:32 suppresses existing questions even when replacements are absent. First test compares show and a title-only revision on one board. Preview can offer phase 1 while show requires review.

The picker owns eligibility. preview-crew.ts:108–132 mixes selection and presentation. Return a typed recommendation and render once. Keep phase 3 authority and receipt checks on apply. dispatch.ts:168 builds dependencies ahead of help. open-crews.ts:63 builds migration ports just to inspect old files. Keep identity checks and legacy diagnostics while moving execution setup to the callers that need it.

## Amendments

1. Merge main preserving D and the existing observation ports. Review only the delta from 1148f5b4a to 2bbe2917, without importing history.
2. Test actual plan, preview and tick callers. Preserve pending evidence and named file peers. Align both hosts and instructions.
3. Exercise help, startup and old installs. Check actual construction separately from imports.

## Defaults applied

Use one registry and the existing output contract. Keep the general architecture checks in D.

## Forks for you

None.
