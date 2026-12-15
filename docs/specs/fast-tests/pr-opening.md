# PR Opening — Fast Tests

## Spec state

Group A shipped phases 1–3 in [PR #48](https://github.com/anton-haskevych/spec-driven/pull/48), squash `af987bd`. Its guard, contract tests and record dependency injection are the starting point. The original 443s timing belongs to November. See the [December audit](research/2026-12-14-test-costs.md) for the revised targets.

**B** delivers 3b–3d independently. **C** contains 3e–3g, then 3a, 4–8 and 9. Use the current base for each group. Preserve existing phase IDs. Do not infer completion, review or release of either group from the older PR.

## Pre-PR checks

Apply these checks to each new group. Keep results scoped to its revision. Reopen the checklist for the next group and preserve the previous result below.

- [ ] gate: pre-pr
- [ ] `bun run test:fast` passes with the Git tripwire armed. The covering real-Git tests pass and the comprehensive run includes them.
- [ ] The trusted-base comparison blocks new unapproved sites and stale entries. The regenerated checklist preserves decisions. Changed-source scanning agrees with full scanning for the affected cases.
- [ ] Removed cases map to surviving protection or an obsolete requirement. Replacement tests detect the representative defect, and normal invocations preserve state on rejection.
- [ ] Record before/after timings, slowest files, failure and skip counts, setup costs and coverage changes. Explain deviations from the reference environment.
- [ ] For B, show measured pilot savings and the outcome of the two-row recovery investigation. For C, verify remaining real boundaries and local isolation. No target is met by skipping or relocating work.

## Group results

| Evidence | B | C |
| --- | --- | --- |
| Revision, environment, normal workflow and failures | [`10f9799` · Group B](research/2026-12-14-local-handoff.md#group-b) · 4,966 fast passes | [`8070d42` · Group C](research/2026-12-14-local-handoff.md#group-c) · 5,052 fast passes |
| Local fast and full, before and after | [133.77 s → 123.66 s](research/2026-12-14-local-handoff.md#local-measurements) · full pending | [123.66 s → 98.83 s](research/2026-12-14-local-handoff.md#local-measurements) · full pending |
| CI full, elapsed and total runner time | Pending | Pending |
| Lock changes, coverage map and slowest ten files | [2,308 locked · B scanner](research/2026-12-14-local-handoff.md#resume-verification) · [slowest ten](research/2026-12-14-local-handoff.md#slowest-fast-files) | [2,273 locked · final scanner](research/2026-12-14-local-handoff.md#resume-verification) · [slowest ten](research/2026-12-14-local-handoff.md#slowest-fast-files) |

## Hosted acceptance

Attach the hosted run after opening the corresponding PR. B can ship measured improvement without reaching the final targets. For C confirm the unchanged full CI command took at most 58s, local fast took at most 1.44s and both passed with equivalent coverage. Keep final acceptance open on missing evidence, unresolved failures or a shortfall. Report the next measured cause. Do not mark these checks complete from a simulation, subset, or pre-PR estimate.
