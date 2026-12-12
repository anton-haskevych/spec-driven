# Phase 3 recon · 2026-12-11

One wave on 06e777d. Two read-only explorers traced the routes and the harness. No tests ran.

## Seam and reuse

- `skills/spec/execute.md:66,76–91` sends tasks elsewhere and joins external phase-exec and inline waves at one synthesis. Keep the candidate in that estimate, in the existing immutable note. The installed 2.80.0 guide uses a bundled explorer instead.
- At `execute.md:99–113` preflight and the code council receive the note. The existing forks and effective approval gate precede decomposition. Lines 119–138 already separate green extraction and the per-unit cycle. The link from review to Red is missing.
- `skills/spec/tools/tests/skill-wiring.test.ts:130–155,194–205` covers review order, evidence and section checks. Reuse the phase 2 style in `skill-startup.test.ts:6–34`. For the task route use `context-command.test.ts:116–122` and `execute.md:229–239`.

## Testing estimate and first test

Bun 1.4.4 and the Markdown reader suffice. No I/O extraction needed. At 246 and 227 lines, respectively, keep both files under 250. Avoid duplicating requirements across explorers. Static tests cannot prove what ran.

**Proposed behavior** — Both routes produce a reviewable first test. In `skills/spec/tools/tests/skill-wiring.test.ts` read the branch guide, run `bun test skill-wiring.test.ts -t 'first behavioral test'` and expect the shared testing estimate to require an expected failing assertion. Today it lists obstacles only.

**Disposable example for reviewers** — A summary of omitted ledger decisions should expose lost decisions. In a temporary Bun project, `summary.test.ts` supplies two omitted phase rows to a stub returning an empty string. Run `bun test summary.test.ts -t 'omitted decisions'`. Expect `summary(rows)` to contain `2 omitted`, currently absent. No fixture exists yet. The smallest setup is a local module and a Bun test beside it.
