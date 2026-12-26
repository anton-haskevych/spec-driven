# Phase 5 preflight

## Findings that change the plan

- `board/model.ts:1–264` exceeds the file cap already. Move the attention union out in a green commit first, preserving public type imports.
- `page/render-card.ts:65–70` asserts nobody is working even when the page has an unobserved report. `page/marks.ts:69–84` also turns a recent report into “now”. The page fix must cover detail and summary.
- `commands/crew/before-start.ts:26–35` reads sharesWith and `commands/crew/start-check.ts:155–170` can promote a row with coordination. New reasons must not leak into scheduling.

## House rules and engineering checks

Clean architecture and dependency inversion constrain reader composition. `tests/runtime-boundaries.test.ts:139–152` checks direct imports including types. Keep Codex binding in worker-hosts. Inject readers in commands, send plain evidence into shared display. Leave `commands/origin-status.ts:135–161` and `commands/crew/tick-ports.ts:17–25` independent.

Domain identity belongs to the source decoder. `claims/document.ts:54–59` and `sessions/own.ts:14–17` accept different tokens. `crew/rules/crews.ts:76–105` gives worker runtime, sometimes a session and launch person. Group exact local matches only on display, preserving uncertain rows and protected versions. Keep age, observed state and claim ownership separate throughout. House error values fit the unavailable result in `runtime/read-sessions.ts:32–55`.

## Amendments

1. Keep the recon first test and add an out-of-project collision. Use project-scoped observations for coverage as well as attribution. A fake RPC must exercise partial data and close.
2. Share qualified display evidence across focus, person and page. Check both sub-minute report text and busy-only indicators. Keep card ownership and answer handling unchanged.
3. Exercise blocked placement plus known overlap in ordinary text and filtered JSON. Preserve crew candidates, including coordination eligibility. Check the targeted caller.
4. Test the actual plan projection with matched and unmatched worker/claim versions. Test published status separately through its existing judge.

## Defaults applied

Use existing source warnings for incomplete coverage. Preserve the current board format with additive display fields.

## Forks for you

None.
