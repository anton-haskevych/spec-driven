# Phase 6 ordinary startup preflight

## Findings that change the plan

1. A parser change alone leaves the required name and empty claims reader in runtime/codex/ordinary-context.ts:99–124 and the raw word check in ordinary-work.ts:75. Placement can lose the identifying changes. Resolve the user input once, then use the selected named invocation for the remaining steps.
2. commands/crew/spec-branch.ts:71 checks warning text count. plan/upgrade.ts:53–65 knows which PRs merged. plan/join-copies.ts:11–17 reads entire worktrees even when only an unrelated note differs. Exclude verified historical evidence at its source while keeping unresolved edits blocking.
3. A collision bypass would let trees/acquire.ts:27 reuse an obsolete checkout. Keep the old refs and select a separate final branch through pr/groups.ts:61–85. Retain unresolved work, open PR and owner checks.
4. tests/ordinary-commands.ts:41 and tests/crew-ordinary-git.ts:69 miss both starting states. Extend their existing setups. The full alias test file need not grow.

## Engineering review

| Lens | Rule | Consequence |
| --- | --- | --- |
| Clean Code | One name per fact | Carry the resolved name in scope instead of raw word zero |
| Clean Architecture | Policy belongs in shared handlers | Keep native session details outside commands/context.ts:98 |
| SOLID | Separate IO and decisions | Keep branch observations out of the record retry callback in crew/spec-branch-start.ts:41 |
| DDD | One source for the final destination | Use the recorded layout for lane base and PR placement |

## Amendments

1. Exercise a real shorthand request, ambiguity and continued scoped work before changing the entry.
2. Check an obsolete branch through handoff and final review hold, verifying its old tip stays unchanged. Validate historical join behavior separately from active conflicts.
3. Use disposable Git for live Codex writes and distinguish observed worker activity from simulated services.

## Defaults applied

Keep the four merged 6b fixes. Exercise affected coverage. Defer live Claude, external PR effects and installation changes.

## Forks for you

None.
