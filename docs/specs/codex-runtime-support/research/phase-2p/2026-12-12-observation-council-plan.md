# Phase 2p persona council on the plan (2026-12-12)

Scope — separate local board evidence from status-only publication, especially stale approvals during retries.

- layers, architecture maintainer, owned proper layers, long-term maintainability and clean architecture.
- consistency, distributed records engineer, owned failure modes, stale evidence and pending work.
- testability, Bun fixture maintainer, owned clean code, smells and observable regression tests.

Three independent read-only Codex delegates reviewed the phase, adjacent recon and preflight amendments and cited source. No tests, edits or further delegation by reviewers.

## Verdicts

| Question | layers | consistency | testability |
|---|---|---|---|
| Verdict and risk | Adopt with amendments. A reverse runtime import cycles, and export failure could hide queues. | Amend before implementation. Normalized status loses evidence changes. | Adopt with test amendments. An unlinked baseline or tip-only assertion could pass incorrectly. |
| Change | Pure view plus supplied texts, explicit ports, pin prior and state. | Copy scope, compare full fresh evidence, require live zero pending. | Start linked, prove a positive control and foreign redaction. Mutate approval in callback. |
| Biggest risk | Retry after unrelated board move. | Replanning on another tip. | Commit followed by late refusal or forwarded push. |

## Adopted

| Plan amendment | Why |
|---|---|
| Keep cached page and redacted report separate from optional named export and PR evidence. Recheck around projection, never expose entries. | layers and testability. record-status.ts:139–165 has both raw entries and public report. |
| Require explicit writer and ports, copied scope and approval, exact evidence on reads and before push, only state changed on original raw document. | layers and consistency. commands/managed-pr-sync.ts:15,157–180 depends on the sender and compares normalized sightings. paired-pr-sync.ts:145–153 protects callback scope. |
| Keep the changed-head red, only stored head differs. Pair with successful status change preserving extensions. Check pending, unknown, throwing and late queue, callback mutation, same verdict with changed evidence and competing tip. Count forwarded pushes. | All three. core/land-on-ref.ts:45–68 retries refused pushes. tests/fake-ref.ts:54–74 supports a real race in memory. |
| Check missing export and plan, malformed queue, changed pointers, unchanged bytes and foreign redaction. | testability. plan/export.ts:18–28 projects without file effects. |

## Not adopted, and why

No dissent or scope forks. Existing legacy and installed wiring remain outside the private boundary. The serialized owner retains any registration, progress and installed work.
