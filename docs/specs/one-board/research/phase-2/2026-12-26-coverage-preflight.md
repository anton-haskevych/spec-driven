## Findings that change the plan

- commands/join.ts:127 and plan/upgrade.ts:105 turn a rejected seed into success. Distinguish existing coverage from rejection.
- record/next-group.ts:50 evaluates projected edits including waiting work. Never allocate there. Only the sending view owns numbers.
- page/needs.ts:28 also consumes attention. Preserve the assignee and check the origin before changing the prompt.

## Clean Code, Architecture, SOLID and DDD against coverage

Keep one pure status and coverage decision in cards, with plain effective facts supplied by callers.
The board commit is the consistency boundary under technical.md, including validated origins.
sync/sender-ports.ts:40 already selects delivery behavior. Keep Git and hub reads there.
Record grouping owns waits and ordering, independent of card rules. hub/schema.ts has 240 lines,
so only add the capability there. Split nextGroup before growing its loop. tests/runtime-boundaries.test.ts:13
checks imports, while sender tests must prove ordering and retry.

## Amendments

1. Share missingSpecCards and safe generation with creation, upgrades, doctor, attention and upkeep.
2. Extend delivery after validating the ordinary edit. Use the resulting view, published files and
   saved prep evidence. Wait on uncertainty. Keep the ordinary op cap and add validated pairs separately.
3. Raise needsWriter on affected saves. Report replacements from confirmed history once in pack or list.
4. Exercise races, earlier queued edits, lost answers, handover, main-only retry, file publication,
   reopen conflicts, and 24/25 specs using the sender and fake record.

## Defaults applied

Use spec attribution for generated text. Keep historical changes readable.

## Forks for you

None.
