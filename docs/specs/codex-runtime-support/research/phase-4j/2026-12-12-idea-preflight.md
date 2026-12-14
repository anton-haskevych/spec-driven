# Phase 4j · Personal preflight

## Findings that change the plan

1. card-source-preview.ts:30–45 accepts only mention or evidence on an existing card. Use a narrow managed idea operation and cards/plans.ts:82 for an actual origin. Revalidate the existing session registration and board before effect. Preserve unrelated source/update decisions.
2. idea-request.ts:185–229 checks for a new file before checking a receipt. Recover the exact committed result under its original request, block other collisions and uncertain delivery. Distinguish close, drop and append at invocation.ts:75–96.
3. planning-entry.ts:70–90 assumes two prior turns. Bind explicit resume to the active prep turn, revalidate the same source at promotion, keep the consumed marker and refuse dirty staging. Keep genuine brief review and downstream controls.
4. writer-readiness.test.ts:160–175 checks the recording preload. real-git/fast-tier.ts:7–20 only observes Git. Retain both and select audited Git cases by name.

## Clean code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Separate idea capture from card source in cardRoute. |
| Functions | Fix here | Split decideIdea by evidence and effect. |
| Comments | Inert | |
| Data | Bites | Keep CardRequest narrow. |
| Errors | Bites | Return holds through Result per house rules. |
| Boundaries | Bites | Verify the selected native turn in captureRestartCodex. |
| Tests | Bites | Start at planning-request and runCoordinationRequest. |
| Classes | Inert | |
| Simple design | Bites | Reuse addCardEdit and promotion. |

## Clean architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency | Bites | Shared idea policy imports no runtime adapter. |
| Circles | Bites | cards owns plans, commands own writes, adapters bind evidence. |
| Crossing | Bites | Plain CardRequest values. |
| Humble object | Bites | Stub sockets at planning-package only. |
| Policy | Bites | Decide collisions outside native reads. |
| Cohesion | Bites | Keep idea-specific behavior beside cards/plans. |
| Coupling | Bites | No new link from managed-cards to Codex. |
| Discoverability | Bites | Update idea.md and prep.md. |
| Outer tests | Bites | Assert actual files and board tip. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Author chooses content, writer owns lease. |
| OCP | Bites | Extend CardRequest without changing source semantics. |
| LSP | Inert | |
| ISP | Bites | No approval field in planningStep. |
| DIP | Bites | Reuse BoardReaders and the record port. |

## Domain

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Capture never implies prep. |
| Entity | Bites | New card ID, immutable origin. |
| Invariants | Bites | Exact bytes in ideaEdit, normalized duplicate comparison. |
| Aggregate | Bites | addCardEdit creates both documents together. |
| Cross aggregate | Bites | No fallback backlog file for board requests. |
| Repository | Bites | One record view at expected tip. |
| Factory | Bites | Reuse sessionDoc. |
| Service | Bites | Keep selection in bindBoardInvocation. |
| Events | Inert | |
| Context | Bites | Separate local and paired authority. |
| Translation | Bites | Keep native evidence out of card policy. |
| Wire | Bites | Reject extra flags and old approval submissions. |
| Specification | Inert | |
| Assertions | Bites | Test pure intent classification independently. |

## Amendments

Use an explicit single-step payload so legacy previews cannot acquire new write rights. Preserve historical evidence. Test lost acknowledgement, changed target, exact origin and genuine unanswered brief stop. Use only disposable file origins.

## Defaults applied

Use existing registration for managed idea writes. Keep explicit saved-source selection and brief writing in one prep turn.

## Forks for you

None.
