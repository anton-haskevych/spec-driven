# Findings that change the plan

- playbook/settings.ts:100-114 scans file plans and checks .git in the project. Drop the scan and use core/spec-folders.ts:76 for origin detection. That shrinks the 250-line file before adding policy.
- plan/upkeep-choices.ts:39-42 skips prep and bannered specs before enrollment. plan/upkeep-batch.ts:9 sees only joins. Fix coverage independently of eligibility, leaving plan protections intact.
- doctor/settings.ts:35 checks a resolved combination that will disappear. Diagnose deliberate settings from the declaration. ../references/tools/checks.md:5 holds the old default linked from ../SKILL.md:142.

## Ownership and constraints

Keep local Git at the Runner boundary and document parsing in playbook. Distinguish absent keys from invalid ones before applying defaults. No network probe. Published settings determine shared writes. Use cards/delivery.ts:65 for effective fields and cards/spec-card.ts:54 for validated creation against the evolving record. Keep commands out of plan as tests/runtime-boundaries.test.ts requires. Never split a card and its source or count a repair as a moved plan.

## Amendments

1. Share resolution between both readers. Exercise valid and malformed inputs, the nested and linked cases, and no origin. Update doctor and stale checkout refusal coverage.
2. Feed uncovered specs through batch validation and the existing operation budget on every attempt. Test retries, status overrides, refusal and stable IDs.
3. Update the skill and its linked playbook reference.

## Defaults applied

Keep raw parsing useful for doctor. Keep explicit off with docs main on main. Allow a card for a plan that stays in files.

## Forks

None identified.
