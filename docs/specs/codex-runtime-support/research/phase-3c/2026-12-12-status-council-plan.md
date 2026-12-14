# Phase 3c · Council on one crew's status · 2026-12-12

Scope is read-only observation across two recorded lanes and proof of no control effects. Three independent Codex reviewers launched together with the same amended brief. All returned static findings only, no edits, tests or further agents.

- architecture owned maintainability, clean architecture and layers, checking the existing scheduler boundary.
- test_design owned clean code and test smells, checking attempted effects and false greens.
- reliability owned stale evidence, identity and failure isolation.

Inputs were phase-3c-crew.md, adjacent status recon and preflight, principles.md and their cited sources. Opinions reviewed against the checkout.

## Verdicts

| Question | architecture | test_design | reliability |
|---|---|---|---|
| Proceed? | Proceed with two test amendments | Amend the proof first | Proceed with three test amendments |
| First red? | Explain held uncertainty for both reconcile origins | Add a waiting sibling and scope the message | Keep unavailable observer distinct from missing |
| Principal hazard? | Empty target log cannot prove no control | Missing RPC and crash evidence | Deriving the observer from the reservation verifies itself |
| Change? | Trap control, distinguish writer and overseer mismatch | Log all methods, require exact refusal and read counts | Reverse handles, break one turn and isolate the second read |

## Adopted

| Change | Evidence and reason |
|---|---|
| Test unknown start and missing observer against a waiting sibling. Explain only the reconciliation row. | All three. crew/managed-check.ts:28–42 and crew/worker-reconcile.ts:75–84 distinguish missing from failed reads. |
| Pass separately recorded handles in reverse order, explicit input and running observations. Change only the questioner's turn and verify the sibling and exact calls. | reliability and test_design. crew/worker-ownership.ts:79–87 compares the turn. crew/managed-tick.ts:77–81 checks the reservation separately. |
| Trap observer control and attempted RPCs before dispatch. Assert from outside the adapter catch, including exact rejection and no report. Check saved data and eligible offers. | architecture and test_design. runtime/codex/crew-status.ts:55–57 rejects targets upstream. tests/installed-restart-fixture.ts:55–62 skips notifications. Use a focused recording socket as in tests/managed-review-socket-fixture.ts:39–47 and the existing exact Codex command double, with no host discovery. |
| Distinguish stale controller and controller plan (no observation), stale worker plan (no preview) and registry drift after observation. | All three. runtime/codex/crew-status.ts:64–83, crew/managed-worker-question.ts:39–45,91–101 and crew/worker-authority.ts:114–121. Assert distinct nonces and per-handle calls. |

## Not adopted, and why

- Correction to both prior notes, verified per reliability. crew/reservations-document.ts:71–76 requires nonempty canonical JSON. crew/reservations.ts:56–59,95–96 short-circuits unchanged reads. Drop the normalization ledger candidate. Lease activity is still expected.
- A list of known mutation handlers alone misses new methods and notifications. Record every frame in the focused socket, keeping shared fixtures untouched.
- Changing both run version and registry identity would obscure the cause. Vary identity alone on read two. Keep the existing runtime checks, registry and control paths unchanged.

No forks. One unit delivers an explicit uncertain hold and paired status regression proof. Private local evidence only. Group T awaits 3g wiring and installed acceptance.
