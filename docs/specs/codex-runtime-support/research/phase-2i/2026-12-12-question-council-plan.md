# Phase 2i · Persona council on the plan · 2026-12-12

Scope covers identity and version preservation from question selection to board mutation and card acknowledgement.
Three independent read-only Codex reviewers launched together. No tests, edits, or delegation by reviewers.

- domain, board record maintainer, owned invariants and long-term maintainability.
- contract, runtime architect, owned proper layers, clean architecture and authority.
- test_design, regression engineer, owned test realism, smells and clean code.

Inputs were the phase, adjacent question recon and preflight notes, and cited source files. Opinions only.

## Verdicts

| Question | domain | contract | test_design |
|---|---|---|---|
| Verdict | Conditional private approval | Conditional private approval | Proceed with amendments for private proof |
| What hurts | Phase lookup after selecting an ID can retarget | Selector can disappear across restart | Parser alone misses a reconstructed target |
| Change | Validate raw history once and bind sole open blob | Separate selection from authorization and reconcile uncertain card results | Use parsed input through writes and test typed receipts |
| What bites | Optional pin lost after three tokens | Previous message still expects phase | Test success cannot prove native receipt acceptance |

## Adopted

| Plan amendment | Reason and owner verification |
|---|---|
| Retain parser red, carry exact ID request spelling including optional pin, return resolved document and answer target together | All three. active-capture.ts:394 compares a digest. question-request.ts:46 drops suffixes. |
| Check safe generated IDs, raw extensions, spec, unique open target and blob before preview. Preserve compatible phase callers and reject direct gate IDs. | Domain. questions/question-doc.ts:93–99 increments the largest number. questions/read.ts:5–14 filters malformed rows. |
| Answer q1, park identical q2, reject old ID, changed version and another session's confirmation without stamp or tip movement. Prove a different editor can use its own confirmation. | Domain and test_design. commands/managed-questions.ts:82–101 distinguishes responder and asker. |
| Exercise source acknowledgement as a pure function with missing, changed and matching actor for landed and queued outcomes | Contract and test_design. commands/managed-board.ts:86–89 supplies attemptedBy. Retain queued warning. |
| Git-only recording runner, disposable self-contained origin, local update-ref with expected SHA, real reads before and after | Test_design. tests/git-repo.ts:101 pushes during setup. core/git-seams.ts:8–31 permits a test publication port. |

## Not adopted, and why

No dissent on scope. No ID to phase substitution for restart. board-decision.ts:100–105 and planning-decisions-native.ts:104–125 require the actual previous text, including selector. Serialized owner must support that spelling and reject missing previous evidence before installed use. No mandatory private gate unavailable. No forks.
