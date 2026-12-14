# Lane merge-back council · 2026-12-13

Three independent read-only Codex reviewers challenged the authorized merge, lease recovery and cleanup plan before code. Inputs were the phase, adjacent recon and owner preflight, and application callers.

- Authority architect covered layers and clean architecture.
- Git engineer covered interruption and maintainability.
- Test specialist covered clean code, fixture drift and smells.

## Verdicts

| Question | Authority | Git | Tests |
|---|---|---|---|
| Decision | Amend then proceed | Amend then proceed | Amend then proceed |
| Risk | Stale writer | Uncertain send | Wrong destination |
| Change | Bind original request across refresh | Retain rejection across replacement | Observe every gate and push |
| Hardest failure | Claim already removed | Losing the old attempt | Lost release acknowledgement |

## Adopted

| Change | Grounding in skills/spec/tools |
|---|---|
| Check both fetch and push URLs and the exact release exception | runtime/codex/lane-request.ts:58–65 |
| Rebind original request and selection after prepare, recover before target lookup | runtime/codex/board-invocation.ts:80 and lane-release.ts:28 |
| Preserve rejection bytes and replace only the verified attempt under lease | publish/managed-lane-attempt.ts:32–57 |
| Demand complete atomic rejection and a descendant spec tip with unchanged other refs | publish/managed-lane-git.ts:49,100 |
| Share scoped close and recheck the registration child | runtime/codex/scoped-release.ts:16 and commands/release-check.ts:97 |
| Test trusted commands, real race, recovery, absent send and policy denial | tests/lane-seed.ts:51 and publication-transport.ts:14–32 |

No forks. First run the registered one-request close, then exercise the refusal and interruption cases.
