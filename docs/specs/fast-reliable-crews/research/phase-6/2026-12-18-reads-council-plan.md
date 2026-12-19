# Phase 6 council, 2026-12-18

Scope covers toolchain migration, status and startup efficiency, and unchanged observations. The CI maintainer reviewed long-term maintainability, the board architect reviewed layering and clean architecture, and the runtime reviewer checked clean code and code smells. Inputs were the adjacent recon and preflight, the phase entry, live callers and migration patch.

## Verdicts

| Question | CI | Board | Runtime |
|---|---|---|---|
| What will hurt? | An in-process tripwire can be skipped | Local mode suppresses live claims | Literal globs can miss spelling distinctions |
| What changes? | Keep log ownership outside the child | Opt in from runManagedStatus | Compare ordered results and decoded bytes |
| What will bite? | Cleanup errors during failed writes | Partial tree counts cached as successes | Reversed blocks and lost Unicode |

## Adopted

| Change | Reason |
|---|---|
| Retain a Bun parent with native test config. Check early exit, raised lock against trusted base and copied CLI. | tests/real-git/fast-tier.ts:10–31 must inspect the child log even after exit |
| Preserve throwing cleanup via a function. | runtime/codex/pickup-state.ts:132–136 prioritizes lost ownership |
| Opt in at commands/managed-status.ts:151–157. Measure zero versus two on the same managed adapter. | tests/claims-live.git.test.ts:148,228 detects an overbroad removal |
| Preserve failed listings and retry partial counts. | claims/held.ts:15 and workspaces/changes.ts:66–72 |
| Compare actual spelling, symlinks and ordering. Keep byte checks and concurrent drains. Reverse transcript entries only. | core/spec-folders.ts:22, core/run.ts:69 and sessions/transcript.ts:28 |

## Not adopted

No scope changes. Choose the glob strategy from observed behavior. No user decisions remain.
