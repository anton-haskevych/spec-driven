# Phase 3d · INT5 code council · 2026-12-12

Scope is retaining trusted delegation evidence and a precise hold through a reserved private scheduler start.

- Integration architect (layers) owns maintainability, clean architecture and proper layers across the host wrappers.
- Principal engineer (holds) owns clean code and failure recovery under lease and caller drift.
- Adversarial tester (tests) owns fixture smells, blind spots and proof of delivery.

Three concurrent independent read-only Codex seats on session-f0ba2ba6, after the two recon readers finished. All returned. No nested work, tests or edits by delegates. Inputs were the 3d phase, adjacent INT5 recon and owner preflight, and the named candidate sources.

## Verdicts

| Question | Layers | Holds | Tests |
|---|---|---|---|
| Verdict | Amend | Amend | Amend |
| What hurts | Reconstructed ports lose methods | Reconcile covers drift too | An owned echo can contain a hold |
| Change | Bind to supplier, retain source getter | Verify retained partial row | Assert exact observed and sent input |
| What bites | Readback can miss a new row | Slot replacement during denial | Assertions swallowed inside the reader |

## Adopted

| Decision | Verified reason |
|---|---|
| Forward the optional method with its supplying receiver through Host, proof connection, lifecycle and world. Leave receipt and scheduler dispatch distinct. | crew-worker.ts:55–58,278–298, worker-lifecycle.ts:30–40 and world-schedule.ts:82–89 reconstruct objects. crew-entry-control.ts:307–318 already isolates delivery. |
| Keep unconfirmed and its stop. Carry the adapter's normalized refusal with the observed session. Require one unconfirmed reconciliation with an exact retained reservation and session before relaying a specific hold. | worker-start.ts:194–206 persists the partial worker. crew-entry-control.ts:320–337 checks previous rows and rereads under lease. A count alone cannot identify a replacement. Keep ambiguous failures generic. |
| Verify receiver and signal outside callback, the stored LOCAL_CODEX identity, challenge and executable first input, skill and turn. Denial and missing evidence keep one slot across replay. Change caller and partial session during qualification. | worker-start.ts:177–185 catches errors. tests/codex-worker-start-fixture.ts:25–29 echoes arbitrary input. crew-worker-lifecycle.test.ts:83–110 already models drift after delivery. |
| Limit the positive recording double to registered execution fixtures. Keep the separate proof fixture typed and unrun. | tests/crew-worker-lifecycle-git.ts:66–119,317–353,412–425,514–518. |

## Not adopted, and why

No widening to the QA wrapper's own generic failure policy at crew-worker.ts:307–308, installed inventory, or read-only status. The assignment authorizes direct forwarding only. No user forks.
