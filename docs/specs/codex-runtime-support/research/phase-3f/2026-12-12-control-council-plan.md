# Phase 3f · Persona council on the plan · 2026-12-12

Scope covers scoped control under lease, finite process evidence and archive release.
Three independent read-only Codex reviewers received the adjacent recon, amended preflight and phase path together. No tests, edits or delegation.

- lease_review covered persistence races, proper layers and clean architecture.
- process_review covered native contracts, failure handling and long-term maintainability.
- contract_review covered clean code, smells and behavioral regression quality.

## Verdicts

| Question | Lease | Process | Contract |
|---|---|---|---|
| Risk | Last read loses authority | Partial tree mistaken for ownership | Missing input hides later turn |
| Change | Pin and recheck pending row | Verify complete lineage synchronously | Pair positive and refusal, retain supersession |
| Worst failure | Release after evidence loss | Signal reused terminal | Stale snapshot enables later control |

## Adopted

| Change | Verified reason |
|---|---|
| Pair same-byte .sent replacement with valid scoped follow and exact effect counts | tests/crew-worker-dispatch.test.ts:65–95 simulates lost response. tests/crew-worker-admission.test.ts:40–65 supplies confirmed start. |
| Pin schema 2 start and dispatch before intent, recheck through last release read | worker-restart.ts:69–80 uses original reservation instance. crew/reservations.ts:181–187 currently refreshes only PRs at the last read. |
| Give the adapter a synchronous saved-state check after native awaits | worker-reconnect.ts:96–120 has a read after the authority check. |
| Require one matching terminal, confirmed command and complete live pinned tree. Record each acknowledgement separately and keep an uncertain termination held | worker-processes.ts:183–196 tolerates partial trees for display. observed.json:103–131 separates termination and exit. |
| Preserve a later turn even with assignment validation. Consume a single item scan per settled read | worker-observe.ts:116–117,190–192,212–217. Test stale snapshot after continuation. |
| Wire typed recording ports through the worker test fixture and retain the original named input for scoped follow | tests/crew-worker-lifecycle-fixture.ts:42–58 forwards a fixed connection. The registered Git case at tests/crew-worker-lifecycle-git.ts:516–546 needs the scoped history in its recording fixture. |

## Not adopted, and why

No broader process support or new launch policy. Live installation, unrelated jobs and installed lab registrations remain excluded. No forks.
