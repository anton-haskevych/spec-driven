# Phase 2o code council · 2026-12-12

Scope covers separate approval, claim and registration cleanup, and restart after an uncertain result. Three independent, concurrent read-only Codex reviewers used the phase and adjacent recon and personal preflight notes. Recovery engineering owned mutation safety. The maintainer reviewed long-term design, dependency direction and clean architecture. The application test specialist reviewed test fidelity, smells and clean code.

|Question|Recovery engineering|Maintainer|Application testing|
|---|---|---|---|
|Verdict|Approve with amendments|Approve with amendments|Adopt with test changes|
|What hurts|One board tip cannot explain two states|Release can invalidate its own proof|Atomic pushes share one counter|
|What to change|Save and compare both tips, repeat final guards|Keep approvals in adapters and leases in the store|Model exact release requests and prior approvals|
|Biggest risk|A successor after lost response|A permanently stranded mirror|False positives from an incorrect turn or missing send|

## Adopted

|Change|Why|
|---|---|
|Compare exact original and prepared record commits, verify both push results and recheck before mirror removal|claims/release-recovery.ts:63 and claims/managed-store.ts:188 handle only one board state and one push result.|
|Keep publication exclusions intact and allow only the matching release evidence during recovery|runtime/codex/pre-send-recovery.ts:47 rejects every release receipt.|
|Assert the distinct reply, actual leases and sole board deletion, lost response, changed child and successor protection|tests/publication-transport.ts:12 conflates all atomic attempts. tests/phase-publication-git.ts:49 hardcodes the request.|

## Not adopted

None. No scope forks.
