## Findings that change the plan

1. The three proposed files have no calling request for either recovered function. Add private page and sync wiring. Keep skills/spec/native-entry.md:13,17 unchanged.
2. tests/paired-pr-sync-remote.ts:109–166 requires broader paired maintenance. Scope status-only rules to the native request, retaining exactRefs at runtime/codex/paired-pr-sync.ts:53–87. The authority for the narrower request must reach the leased handler at commands/managed-board.ts:115–119.
3. commands/record-export.ts:51–63 can call defaultBranch and gh. Local inspection can use only a cached ref for frozen progress. Preserve PRs and queue on absent export inputs. tests/real-git/tripwire.ts:5–12 excludes Git cases. Verify sends explicitly.

## Clean Code against the application

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Distinguish recordedPrs from current observation. |
| Functions | Bites | Separate pageData from file reads. |
| Comments | Inert | |
| Data | Bites | Keep RecordView read only. |
| Errors | Bites | House Result and null pending outrank exceptions. |
| Boundaries | Bites | Inject Runner at readPrObservation. |
| Tests | Bites | Prove both changed and stable PRs through the request. |
| Classes | Inert | |
| Simple design | Bites | Reuse boardCommands. |

## Clean Architecture against the application

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency | Bites | No Codex import into managedBoard. |
| Circles | Bites | Native capture, shared command, plan projection, record port. |
| Boundary data | Bites | Pass PrEvidence to policy. |
| Humble object | Bites | Inject native capture at the reader. |
| Policy and detail | Bites | Keep sendApprovedPr above RecordPorts. |
| REP | Inert | |
| CCP | Bites | Keep request and reply in pr-sync-request. |
| CRP | Bites | No board writer on local read. |
| ADP | Bites | Pass writeManagedPrSync by value into sender. |
| SDP | Bites | Reuse existing GitSeams. |
| SAP | Inert | |
| Screaming architecture | Bites | Name export preview for checkout evidence. |
| Tests outermost | Bites | Fixture responses stay under tests. |

## SOLID against the application

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Reader sees recorded values, editor approves sync. |
| OCP | Bites | Retain legacy recordPr and paired historical edits. |
| LSP | Bites | Preserve failed push results in approvedBoard. |
| ISP | Bites | Page input needs only read capabilities. |
| DIP | Bites | Use BoardReaders and bound runner. |

## DDD against the application

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Label recorded PR and pending local work separately. |
| Entity and value | Bites | A PrDoc number alone cannot identify its approved version. |
| Invariants | Bites | Native approval binds turn, sender checks prior and resulting state. |
| Aggregate | Bites | Only one approved PR status may change. |
| Cross-aggregate | Bites | Recheck latest evidence before push, no atomic GitHub guarantee. |
| Repository | Bites | Reuse recordPortsOf. |
| Factories | Bites | Seed sessionDoc and prDoc with matching branch. |
| Services | Bites | Keep prSyncPlan as policy. |
| Events | Inert | |
| Kernel | Bites | Keep managedBoard host-neutral. |
| Anti-corruption | Bites | Use parsePrObservation on recorded GraphQL. |
| Published language | Bites | Keep pageSummary shape. |
| Specification | Inert | |
| Pure functions | Bites | Reuse localPageEvidence. |

## Amendments

1. Feed real validated local texts into page rows and HTML and JSON. Share a snapshot reader with nativeRecordReader and replace the parallel test-only inspection path. Recheck around projection. Leave actual export behind its approval.
2. Add private coordination dispatch for PR sync and its reply after P. Inject BoardReaders, use bound runner. Carry strict status approval through paired-pr-sync to sendApprovedPr inside managedBoard, preserving paired guards. Surface nonempty or unknown queue. No public activation.
3. Register proof of one-shot exact approval, status-only diff and refused drift including pending work after approval. Use real disposable Git, synthetic capture, recorded queries. Verify summary, private page and unchanged queue and refs. No default discovery.

## Defaults applied

Only private request wiring. Keep broader paired maintenance separate from linked status confirmation.

## Forks for you

None.
