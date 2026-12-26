# Phase 1 council on the board default, 2026-12-26

Scope covers policy at both readers and safe coverage during upkeep.
Architecture traced dependency direction and authority. Migration checked replay, failure and long-term ownership.
Regression testing checked observable outcomes, fixture realism and clean code. All three independently read
the source, phase, technical rules and adjacent recon and preflight notes.

## Verdicts

| Question | Architecture | Migration | Regression testing |
|---|---|---|---|
| Who decides? | Playbook with known origin | Published tip for writes | Keep declarations for doctor |
| What moves? | Only eligible plans | Repair cards after joins | Report joins separately |
| What can fail? | Stale permission | Competing export, offline push | A refusal lost during banner recovery |

## Adopted

| Change | Evidence under skills/spec/tools |
|---|---|
| Read settings relative to the project and detect origin at gitRoot. Test cwd, PR and docs together. | Architecture and tests, core/git.ts:11 and tests/stub-runner.ts:16 ignore cwd in canned answers. |
| Resolve board and docs together before defaults erase invalid input. Explain both opt-outs, including the explicit conflict. | Architecture, core/read-fields.ts:3 and doctor/settings.ts:35. The brief requires both explanations. |
| Update fixtures that use omitted keys to mean off and give launch tests an origin. | Tests, tests/crew-spec-branch-start.test.ts:162, tests/plan-command.git.test.ts:129, tests/mainline-record.git.test.ts:60 and tests/upkeep-start.test.ts:31. |
| Keep the join planner. Reuse published coverage planning, validate and budget whole items, then advance the view. Give repairs alone their own subject. | Migration, plan/published-coverage.ts:21 and plan/upkeep-batch.ts:19. record/event-rules.ts:25 counts confirmed spec paths. |
| Re-evaluate against both tips, including during banner recovery. Test competing coverage, opt-out, export and refused seeds. Stop on offline delivery. | All, plan/board-upkeep.ts:43–65,95–98 and core/land-on-ref.ts:64–66. |
| Keep verified card repairs independent of holder uncertainty. Leave plans and banners untouched when ownership is unknown. | Architecture, plan/upkeep-holders.ts:13–24. |

## Limits

- General publication of authored docs in publish/publish.ts:58 is a separate operation. This switch governs board moves. Keep the existing branch publication contract in tests/landing-decisions.test.ts:122.
- Preserve the current ability to read existing work even with unrelated settings warnings. Keep the existing conservative validation of automatic moves distinct from manual use.
- Check settings at board migration boundaries. Avoid changing the ordinary tick, release and lane protocols in this phase.
