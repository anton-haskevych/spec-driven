# 3l · Personal preflight

## Findings that change the plan

1. The three suggested files omit both selection and confirmation. D/joined-selection.ts:27, D/crew-confirmation.ts:97 and D/crew-worker.ts:42 must admit the exact held choice through the named private entry.
2. D/crew-confirmation.ts:46 hashes mutable PR detail. A hold label arriving after send cannot be used to reconstruct the initial approval. Retain the original proof, verify identity independently on each read and use live evidence for closure.
3. D/worker-reconnect.ts:145 and D/worker-observe.ts:89 assume an execute prompt and name. A stored row alone cannot prove the original assignment. D/worker-dispatch.ts:40–64 already captures the qualified outbound frame.
4. launch/held-pr-reader.ts:193 requires GitHub while D/crew-registry-read.ts:66 requires a file origin. Inject only external observations. Keep policy, leases and real Git checks inside the application.
5. tests/real-git/tripwire.ts:5 excludes Git tests. Run the registered caller separately. The Git tripwire cannot observe discovery. Preserve tests/writer-readiness-preload.ts:9–27 and check the recording assertions.

## Clean Code
|Rule|Verdict|Consequence|
|---|---|---|
|Names, simple design|Bites|Use target.kind and heldPr in worker-start.ts|
|Functions, comments|Bites|Separate PR inspection from workerCheckout|
|Objects and data|Bites|ManagedChoice remains plain|
|Errors|Bites|Keep restartHold on missing evidence|
|Boundaries and tests|Bites|Assert the command and actual sent frame|
|Classes|Inert| |

## Clean Architecture
|Rule|Verdict|Consequence|
|---|---|---|
|Dependency rule and circles|Bites|JoinedCrew supplies readers to shared policy|
|Plain boundaries and humble objects|Bites|HeldPrReader isolates external detail|
|Policy and detail|Bites|managedOffers decides eligibility|
|Cohesion and coupling|Bites|Keep reader out of reservations|
|Screaming architecture|Bites|Name the joined PR module by its responsibility|
|Outer tests|Bites|Run through runCodexCommand|

## SOLID
|Rule|Verdict|Consequence|
|---|---|---|
|SRP|Bites|Controller approves, worker observes|
|OCP|Bites|Reuse heldPrCheck for future 3m|
|LSP|Bites|Keep unscoped and receipt callers separate|
|ISP|Bites|PR reader supplies no launch authority|
|DIP|Bites|Use existing HeldPrReader port|

## DDD
|Rule|Verdict|Consequence|
|---|---|---|
|Language, values and invariants|Bites|PR group differs from a phase in the worker title|
|Aggregate and repository|Bites|Keep one reservation transaction and sibling continuity|
|Cross aggregate|Bites|Recheck live publication before a verdict|
|Factories and policies|Bites|Reuse joinedPorts and planInteractivePr|
|Events|Inert| |
|Context, shared kernel|Bites|Keep board-wide and interactive scope unchanged|
|Translation and wire|Bites|Validate qualifiedSend against the exact PR|
|Specification and assertions|Bites|Check drift with single-field changes|

## Amendments

1. Use named joined scheduling, currentCheckout, prPolicy, live list and details, matching record and remote refs. Keep hold mandatory. No new command.
2. Use existing scoped qualification, reservation, sent frame and start proof. Verify the original approval and fresh PR separately. Recover both acknowledged and uncertain starts. Reject changed worker input.
3. Prove an observed held verdict through shared closure and process checks. Do not archive or merge. Extend the recon assertion to cover concurrent slots and a fresh process. Keep large files below the cap by extracting target checks and registering a separate case.

## Defaults applied

Use the existing named crew boundary for held PRs. Board-wide runs retain their execution-only restriction at D/crew-entry-control.ts:36.

## Forks for you

None.
