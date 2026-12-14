# Phase 4e · Personal preflight · 2026-12-12

## Findings that change the plan

1. The original proof in tests/idea-promotion.test.ts:48–59 ends at record operations. cards/source-doc.ts:36 loses the quote on read. Global requiredText normalization is correct for metadata. Keep validation and make only quote lossless.
2. cards/intents.ts:58–69 compares a normalized quote before checking raw attribution. cards/plans.ts:118 can report unchanged without that check. Preserve normalized matching and ambiguity checks. launch/request.ts:16–20 allows leading space. Protect the pinned request validators explicitly before any fast run, including tests/card-source-request.test.ts:25–29.
3. tests/planning-fixture.ts:30 covers internal spaces only. tests/planning-live-cases.ts:58–79 runs the actual packaged command with fixture sockets. Exercise exact bytes from private submission through prep. tests/real-git-allowlist.test.ts:32–74 cannot verify case registration or host safety.
4. The recovered parser at backlog/items.ts:42 assumes CR before the framing LF is always file syntax. For captures written with LF, preserve a user CR. Respect existing CRLF documents.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Distinguish a canonical input from readSourceDoc |
| Functions | Bites | Keep checkCard focused on identity and attribution |
| Comments | Bites | Explain only framing ambiguity in parseBacklogItem |
| Objects and data | Bites | Keep SourceDoc unchanged |
| Errors | Bites | Keep DocRead problems, no exception for invalid quotes |
| Boundaries | Bites | Read untrimmed bytes via readFileSync |
| Tests | Bites | Red on list JSON, separate packaged path |
| Classes | Inert | |
| Simple design | Bites | Use planningSession without another daemon implementation |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency | Bites | cards/source-doc has no runtime imports |
| Circles | Bites | Quote values in cards, request translation in adapters |
| Data crossing | Bites | Plain SourceDoc and existing record layout |
| Humble object | Bites | Keep planning-host discovery at the edge |
| Policy and detail | Bites | Pin comparisons belong with source validation |
| REP CCP CRP | Bites | Keep validation together for preview and paired-cards |
| ADP SDP SAP | Bites | No commands imported from cards |
| Screaming architecture | Inert | |
| Outermost tests | Bites | Bind planningSession only in the Git tier |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Author owns wording, writer owns attribution |
| OCP | Bites | readSourceDoc covers all source roles |
| LSP | Inert | |
| ISP | Bites | Existing PhaseDeps fakes suffice |
| DIP | Bites | Keep recording seams at fakeCheckout and planningSession |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Origin quote differs from a card note |
| Entity and value | Bites | Source text and duplicate identity differ |
| Invariants | Bites | Preserve nonblank and contact rules in readSourceFields |
| Aggregate | Bites | Keep importCardPlan duplicate-by-ref check |
| Cross-aggregate | Inert | |
| Repository | Inert | |
| Factories | Bites | Reuse sourceDoc and capture fixtures |
| Services | Bites | Existing managedSourcePlan owns retry |
| Events | Inert | |
| Context and kernel | Bites | Same parser for backlog import and promotion |
| Anti-corruption | Bites | Paired input remains canonical at paired-cards.ts:44 |
| Published language | Bites | Unchanged card list JSON shape |
| Specification | Inert | |
| Pure assertions | Bites | Verify exact read plus mismatched actor |

## Amendments

1. Register four cases through planningEntryCases. Add a separate packaged capture, stale refusal and prep case there. Compare raw capture, archive and brief. Recheck same-session question, clean original and untouched refs. Reuse the existing local lock and receipt. Remove the obsolete requireCapture switch if no behavior depends on it.
2. Preserve one framing newline using the file's line ending. Verify actual card import and list via injected commands. Keep trimmed role/quote duplicate identity separate from exact persisted text. Keep the existing canonical input checks through a shared source helper. No new CLI or record layout.
3. Inspect fast guard and child paths, use a push-free local Git harness. Separate public activation and installation from private proof.

## Defaults applied

Use the frontmatter line ending for file framing. Preserve normalized duplicate identity and exact raw attribution.

## Forks for you

None.
