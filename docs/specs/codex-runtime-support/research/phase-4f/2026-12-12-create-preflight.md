# Phase 4f · owner preflight

## Findings that change the plan

1. planning-entry-native.ts:16–76 already checks the selected author. The actual gap is in planning-entry-local.ts:22–35,120–149 and doctor/phases.ts:12–28. New drafts need stronger checks than historical readers. Keep the flat file pilot and support the canonical folder plan when downstream checks can use it.
2. doctor/task-phases.ts:16–31 and doctor/ledger.ts:59–76 warn on invalid new layouts. core/phase-edges.ts:13–31 silently discards malformed input. Reject invalid new drafts before staging. Keep staged doctor as an independent check.
3. planning-spin-off.ts:59–74,190–196 protects seeded input. Ordinary prep can lose prior fields or replace evidence before approval. Preserve earlier snapshots and decisions while allowing another wave. planning-entry-local.ts:186 has a generic commit message. Record pending review and publication durably for create.
4. author-review-plan.ts:23–52 reads older plans using creationFiles. Keep its byte ordering and question reconstruction. tests/planning-fixture.ts:21–27 feeds compact drafts to several callers, including planning-spin-off.ts:216 which adds a design. Update producers consistently.

## Clean Code
| Rule | Verdict | Consequence |
|---|---|---|
| Names and distinctions | Bites | Distinguish creation from historical creationFiles |
| Small functions, arguments and abstraction | Bites | Pass draft map to file plan policy. Keep planning-entry.ts (239) orchestration only |
| Command/query and side effects | Bites | Validate before commitPlanningFiles |
| Comments | Inert | |
| Data encapsulation and reach | Bites | specStateFrom accepts a reader |
| Errors | Bites | Use local Result or refusal convention in creation |
| Boundary and tests | Bites | planningSession at actual packaged request plus pure tests |
| Classes | Inert | |
| Simple design | Bites | Reuse doctor validators and entryTasks |

## Clean Architecture
| Rule | Verdict | Consequence |
|---|---|---|
| Direction and circles | Bites | plan policy consumes files and SpecState. Native adapter supplies Git and author |
| Plain data across boundaries | Bites | No native types in policy |
| Humble object and detail | Bites | Keep Git concerns with planning-entry |
| Cohesion, coupling and cycles | Bites | Avoid importing planning-spin-off from planning-entry-local |
| Discoverability | Bites | Name file creation policy beside plan readers |
| Tests outside | Bites | Reuse tests/planning-live-cases only in Git tier |

## SOLID
| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Author chooses content. Plan reader owns structural rules |
| OCP | Bites | Reuse isGateKind and projectFieldValues |
| LSP | Bites | Draft reader returns undefined for absent files |
| ISP | Bites | Narrow policy to document values |
| DIP | Bites | Preserve Runner and injected recording transports |

## DDD
| Rule | Verdict | Consequence |
|---|---|---|
| Language and context | Bites | Distinguish task phase, group and approval |
| Entity and value | Bites | Phase id owns one pointer. Draft bytes are values |
| Invariant owner and aggregate | Bites | Validate coverage over the whole plan |
| Cross aggregate | Bites | Preserve planningRefusal on both checkouts |
| Repository and factory | Bites | Reuse specStateFrom rather than another parser |
| Services and policy | Bites | phaseEdgeIssues checks dependencies |
| Events | Inert | |
| Shared kernel | Bites | core/progress and core/phase-title define readable rows |
| Translation and wire | Bites | Preserve planningStep and prompt digest |
| Specification and assertions | Bites | Pure draft checks precede writes |

## Amendments

1. Add shared draft validation using existing readers. Check complete files, one open row per phase, deliverables, raw edge shape, groups, gates, taxonomy, index and graph. Preserve existing readers and staged doctor. Update private guidance.
2. Preserve approved stub decisions and additive research. Reuse selection and receipt checks. Record pending actions in the isolated commit.
3. First red as in recon. Add packaged registered mixed-plan proof in its own file. Assert failures before staging and unchanged original, refs, board and research. Exercise existing late-refusal case. Fast tripwire covers Git only. Recheck 850ef0a7 recording hooks and inherited audit. Never run the mixed pilot-workspace file.

## Defaults applied

Allow unnamed groups for wholly ungrouped code as in pr/groups.ts. Require PR checks only for plans containing code.

## Forks for you

None.
