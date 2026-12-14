# 4g personal preflight

## Findings that change the plan

1. skills/spec/create.md:335 and tools/runtime/codex/plan-draft.ts:73 require a new board batch with no progress file. commands/managed-join.ts:143 requires the opposite. Use runPlanApply for the new plan. Never migrate after failing to read authority.
2. X/author-bridge.ts:105–117 (X is tools/runtime/codex) checks one item on recovery. X/planning-decisions-native.ts:143 already checks exact final questions, replies and uniqueness. Verify historic evidence, including an interrupted last turn, before accepting a saved send. X/planning-publication.ts:100 accepts pending but the review consumer requires published.
3. X/plan-apply.ts:137 loses the attempted SHA. Bind it before push, including registration cleanup. Rebuild the original preview from its pinned base, verify actual immutable history, and refuse competing work. A matching version alone is insufficient.
4. tests/real-git/tripwire.ts:5 excludes Git suites. Existing tests/board-command-checks.ts:203 tests ordinary success only. Exercise actual registered Git cases under isolated Git. Guard 850ef0a7 is unchanged. No files at the cap need extending.

## Clean Code

|Rule|Verdict|Consequence|
|---|---|---|
|Names|Bites|Distinguish reconciliation from a reply in plan-apply|
|Functions|Bites|Extract finalization from apply|
|Comments|Inert| |
|Objects and data|Bites|Bind plain saved evidence at authorSnapshot|
|Errors|Bites|Return existing Result and retain uncertainty in runPlanApply|
|Boundaries|Bites|Wrap RecordPort.push only for the approved send|
|Tests|Bites|Observe actual refs and pending recovery with recordedGit|
|Classes|Inert| |
|Simple design|Bites|Reuse reviewInvitation|

## Clean Architecture

|Rule|Verdict|Consequence|
|---|---|---|
|Dependency rule|Bites|Keep host turn reads above record/write|
|Circles|Bites|CLI decodes, bridge verifies, existing writers mutate|
|Crossing|Bites|Use FileChange and Tip for board proof|
|Humble object|Bites|Inject boardCommands readers only at external boundary|
|Policy|Bites|Keep policyMatches authoritative|
|Cohesion|Bites|Group attempt proof beside plan-apply|
|Coupling|Bites|Avoid imports from writers into planning-request in reverse|
|Screaming architecture|Bites|Name plan publication explicitly|
|Tests|Bites|No fixture imports in package|

## SOLID

|Rule|Verdict|Consequence|
|---|---|---|
|SRP|Bites|Native author proves intent, record writer enforces version|
|OCP|Bites|Extend private request only|
|LSP|Bites|Retain RecordPort outcome on disconnect|
|ISP|Bites|Pass only required Git and record evidence|
|DIP|Bites|Use existing Runner, BoardReaders and RPC ports|

## DDD

|Rule|Verdict|Consequence|
|---|---|---|
|Language|Bites|Join and creation are separate actions|
|Entity and value|Bites|Use qualified SessionRef and immutable SHA|
|Invariants|Bites|draftSource pins content, applyBoardDecision checks absence|
|Aggregate|Bites|One record batch including stamp|
|Cross-aggregate|Bites|Create stub only after exact remote end|
|Repository|Bites|Use gitRecordPort|
|Factory|Bites|Reuse boardCommands|
|Service|Bites|Preserve runAuthorBridge|
|Events|Inert| |
|Bounded context|Bites|Keep local planningRefusal|
|Translation|Bites|Use nativeRoot|
|Wire|Bites|Reject supplied identity or approval fields|
|Specification|Inert| |
|Pure rules|Bites|Compare expected record tree separately|

## Amendments

1. Add private publication question, reply and reconciliation from the actual author entry. Bind same selected prep, Git author, scoped committed plan, destination and independent consent. Keep local mode isolated. Preserve pending proof on uncertainty.
2. Journal board attempts before either send. Confirm the pinned creation, exact actor, v1 and sole cleanup. Recover only verified remaining steps with unchanged source, live writer and original approval. Test changed inputs, lost acknowledgements and competing work through both callers.

## Defaults applied

Use existing docs-main snapshot policy for the isolated file writer and plan apply for new board plans. No branch push authority inferred from missing settings.

## Forks for you

None.
