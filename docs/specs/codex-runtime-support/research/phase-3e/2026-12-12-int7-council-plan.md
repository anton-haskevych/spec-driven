# Phase 3e code council · INT7 · 2026-12-12

Scope — one dispatched worker turn through disconnect, restart and decision routing.

- Durability engineer owned crash windows and maintainability.
- Protocol engineer owned request identity, layers and clean architecture.
- Transport test engineer owned send timing, testability, smells and clean code.

Three independent parallel Codex reviewers read the adjacent INT7 recon and amended preflight, boot sources and incoming reconnect. Opinions only. All finished.

## Verdicts

| Question | Durability | Protocol | Transport |
|---|---|---|---|
| Verdict | Amend | Amend | Amend |
| Risk | Owned before normal receipt | Same handle can be superseded | Invocation can fail before send |
| Change | Pin both observations and partial instance | Separate current native request from board preview | Witness serialized frame after send |
| Likely failure | Partial pin invalid after CAS | Zero or resolved ID | Evidence swapped during scan |

## Adopted

| Amendment | Verified reason |
|---|---|
| Bind distinct exclusive records to confirmation and partial instance. Refuse existing start receipt and re-read before CAS. Validate new owned instance under normal receipt lease. | worker-restart.ts:61–90 and crew/reservations.ts:56–59 replace the partial file on adoption. Incoming worker-reconnect.ts:177–193 needs fresh dispatches. Hold a crash between adoption and receipt. |
| Forward per-send witness through crew-worker.ts:137–144,297–300. Share qualification predicate. Use controlled transport, distinguish refusal, loss, duplication and changed records. | probe-rpc.ts:97–107 can reject without sending. tests/codex-worker-start-fixture.ts:59–61 only logs calls. First red expects a fresh controller to recover a lost sent frame via observeRestartedWorker, holding the exact turn with one outbound frame. |
| Expose a stable pending native request only for an exact held owned turn. Validate method, item, ID including zero and current status. Exercise actual board callers against later activity. | tests/fixtures/codex-lifecycle/observed.json:152–178 includes resolution. crew/managed-check.ts:61–65 and managed-tick.ts:177–179 need current ownership on readback too. |

## Not adopted

No conflicting advice. No new answer transport, approval, bootstrap or automatic receipt reconstruction. These would exceed the assignment. No forks.
