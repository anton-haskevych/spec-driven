# Phase 5 caller traces on 92421bfe

- record/confirmed.ts:100 calls replacementEvents on a landed card edit. cards/confirmed.ts:10,25 checks the immutable origin against SPEC_APP from spec-card.ts:28, importing creation to recognize an event. board/card-rows.ts:6,27 reads that same identity. First red test checks that confirmation cannot load creation, even through a helper.
- plan/revision/history.ts:22,40 validates groups and restores task identities. plan/docs/new-tasks.ts:5 reserves moved and transferred ids. plan-join.test.ts:19 exercises history and plan-revision.test.ts rejects duplicates and unknown phases. Reuse these. A configured three-module loop must fail independently of the current clean graph.
- Both project PostToolUse registrations invoke scripts/contributor-checks.ts:26 with three seconds. It stops at eight paths and emits runtime suggestions only. Exercise real configured lint on the tenth destination.
- package.json:6 invokes scripts/phase-tests.ts:42. Its simulator union is after selection, where architecture belongs too. CI invokes verify at .github/workflows/plugin-metadata.yml:30.
