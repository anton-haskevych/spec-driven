# Phase 4e · Personal preflight · 2026-12-12

## Findings that change the plan

1. Capture and archive already exist at runtime/codex/planning-entry-local.ts:68–117. Preserve the body at backlog/items.ts:42. tests/backlog.test.ts:22–33 expects the file terminator excluded. Keep blank-only content empty.
2. planning-entry.ts:79–86,125–130,202–215 allows a direct entry without a receipt. The controller at author-review-cycle.ts:69–70 already demands one. Keep that approved path, close the unverified native shortcut and prove rejection after a restored HEAD. Leave the historical injected test contract under review.
3. idea-request.ts:47–54 pins committed checkout identities but cannot see an original index-only change. Follow :159–165 at promotion. Recheck original evidence under serialization before and after staging.
4. tests/real-git-allowlist.test.ts:32–74 checks discovery and imports, not positive receipt verification. tests/planning-entry-cases.ts:63–64 separates two entry modes. Test the strict mode with a real disposable file and simulated session, including a stale and repeat attempt. Shared registration stays with the serialized owner.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Use promotion terminology from planning-entry-local.ts:103 |
| Functions | Bites | Keep receipt consumption out of enter at planning-entry.ts:112 |
| Comments | Bites | Explain why failure spends a decision at planning-entry.ts:108 |
| Objects and data | Bites | Preserve BacklogItem at items.ts:10 |
| Errors | Bites | Result and changed at planning-entry.ts:34 override exception preference |
| Boundaries | Bites | Keep Bun YAML behind core/frontmatter.ts:23 |
| Tests | Bites | First red compares actual brief at planning-entry-local.ts:116 |
| Classes | Inert | |
| Simple design | Bites | Use archiveIdea at planning-entry-local.ts:84 unchanged |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency | Bites | No host import from backlog/items.ts:1–4 |
| Circles | Bites | Item value and application policy inward, planning-entry.ts:90 adapter over Git and native ports |
| Data crossing | Bites | Keep edits at planning-entry-local.ts:19 plain |
| Humble object | Bites | Session reads stay in planning-entry-native.ts:18 |
| Policy and detail | Bites | Local receipt belongs by planning-entry.ts:108 |
| REP CCP CRP | Bites | Share the one parser at items.ts:32 with cards/backlog-card.ts:21 |
| ADP SDP SAP | Bites | No reverse import to planning-entry.ts from backlog |
| Screaming architecture | Inert | |
| Tests outermost | Bites | Reuse tests/planning-entry-cases.ts:49 |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Author owns text, adapter owns decision at planning-entry.ts:79 |
| OCP | Bites | Both resumed and new captures use idea-request.ts:47 |
| LSP | Inert | |
| ISP | Bites | Keep AuthorDeps at author-bridge.ts:31 |
| DIP | Bites | Inject observer and connection via tests/planning-entry-cases.ts:60 |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | ../idea.md:69 distinguishes promotion and closure |
| Entity and value | Bites | File identity and body differ at items.ts:10 |
| Invariants | Bites | Whitespace-only must still fail planning-entry-local.ts:95 |
| Aggregate | Bites | Move and brief in one commit at planning-entry.ts:146 |
| Cross-aggregate | Inert | |
| Repository | Inert | |
| Factory | Bites | Use tests/planning-entry-cases.ts:49 |
| Services and policies | Bites | Keep duplicate import at cards/backlog-card.ts:26 |
| Events | Inert | |
| Context and shared kernel | Bites | BacklogItem feeds both file and card intents at items.ts:10 |
| Anti-corruption | Bites | Native turns decoded at planning-entry-native.ts:32 |
| Published language | Inert | |
| Specification | Inert | |
| Pure assertions | Bites | Exact text at items.ts:42, no added I/O |

## Amendments

1. Strip only one file terminator from nonblank bodies. Test both consumers and unchanged closure bytes.
2. Require verified capture on native promotion. Under the existing write lock reserve a one-use marker in the pilot Git directory keyed to the approved author and capture turn, only after verification and before the index changes. Keep checking the original pin. An uncertain attempt requires fresh approval. Recheck original cleanliness and conflicts. No second protocol or writable board fallback.
3. Prove exact brief approval, replay after restoring the tree, changed decision and staged conflict with injected ports. Keep the 215-line adapter under 250 and functions under 50. Use the 4a fixture design, no historical helper execution. First red stands.

## Defaults applied

Treat one final newline as file framing. Keep approval evidence local even after an uncertain write.

## Forks for you

None. Group I installed and publication checks remain deferred per pr-opening.md:43. No ledger edit under the assignment.
