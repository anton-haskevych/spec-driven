# 3l · Personal preflight for delivery repair

## Findings that change the plan

1. The generic pending reply at launch/interactive-request.ts:239–246 occurs before the held controller reaches its existing ticket verification. Preserve the inventory, required session join, local and remote claims, paired sources, floor and pre-capture checks at runtime/codex/writer-project.ts:96–162. Only explicit held reconciliation may supply an independently witnessed occupant. No switch to allow pending writers.
2. Use launch/interactive.ts:87–102 to construct the approved PR target from the validated plan and checked installation. The persisted target and question must serialize identically. Keep proposal hashing, exact input matching and hold checks unchanged.
3. The witness at runtime/codex/launch-witness.ts:116–124 alone does not bind a delivery. Reuse the original ticket validation at interactive-receiver.ts:47–60 and process-bound terminal transcript proof at launch/interactive-request-claude.ts:64–89. Full sender and approval checks still follow capture.

## Clean Code
| Rule | Verdict | Consequence |
|---|---|---|
|Names and functions|Bites|Name a held receiver explicitly and isolate receipt validation|
|Errors and boundaries|Bites|Return a hold on malformed, absent or conflicting evidence|
|Comments and tests|Bites|Explain why an unobserved launch is counted and test both directions|
|Classes|Inert| |

## Clean Architecture
| Rule | Verdict | Consequence |
|---|---|---|
|Dependencies and policy|Bites|Keep receipt resolution outside shared writer requirements|
|Adapters and data|Bites|Pass exact identity into local inventory and retain normal catalog gates|
|Cohesion and tests|Bites|Check actual recorded callers with unmodified reservations|

## SOLID
| Rule | Verdict | Consequence |
|---|---|---|
|SRP and DIP|Bites|Host translates receipts, writer policy counts participants|
|OCP and LSP|Bites|Normal restart, activation, execution and unrelated selections still reject pending work|
|ISP|Bites|Only the reconciliation path receives recovery context|

## DDD
| Rule | Verdict | Consequence |
|---|---|---|
|Identity and language|Bites|A witnessed receiver remains pending until the exact approval and lease are verified|
|Aggregate and policy|Bites|Preserve serialized reservations and shared target construction|
|Published language|Bites|No new receipt schema or fallback for altered question bytes|
|Events|Inert| |

## Amendments

Use a scoped, read-only held reconciliation admission. Require one exact unobserved attempt, matching source, current checkout and active receiver, original proof and complete inventory. Preserve other job checks, reject substitution and retain full observation verification. Reuse interactiveTarget for the approval. Add targeted tests plus both failing recorded cases. Verify that generic discovery still refuses and retains the slot.

## Defaults applied

Keep the exception specific to explicit held PR reconciliation. Unchanged 3l work retains its prior council.

## Forks for you

None.
