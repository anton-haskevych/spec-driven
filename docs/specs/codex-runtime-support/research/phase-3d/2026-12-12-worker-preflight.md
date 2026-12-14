# Phase 3d · rank 9/36 · S · owner preflight

## Findings that change the plan

1. Reservation and exact delivery already exist at crew/reservations.ts:62–90,99–154 and runtime/codex/worker-start-native.ts:56–107. Keep them. The turn ID exists only after send. Bind it by verified readback and the owned handle, never a guessed ID in the brief.
2. runtime/codex/worker-start.ts:145–163 saves a partial session before naming. Inspect the fresh named idle root before the final authority check. Missing capability means an explicit delegation hold with this reservation still occupied. The controller cannot vouch for a child by reporting its own tools.
3. runtime/codex/crew-registry-read.ts:115–160 binds inventory, while tests/crew-tick-fixture.ts:61–115 uses unscoped authority. A legacy owned turn cannot count as qualified. Keep its transport compatibility without authorizing implementation. Scope and generation must agree on real starts.
4. ../execute.md:208–224 assumes system prompt delivery. Recognize the verified native first turn only. Keep rules there and use a short pointer beside the shared renderer at crew/brief.ts:16–28. No self-approval or inferred success.

## Clean Code against worker admission

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | WorkerDelegation describes an observation, not an owned turn |
| Functions | Bites | Separate pure admission from dispatch at worker-start.ts:145 |
| Comments | Bites | Document the observation trust boundary on WorkerStartPorts |
| Objects vs data | Bites | Clone the binding before handing it to the reader |
| Errors | Bites | principles §15 requires Result values over thrown boundary errors |
| Boundaries | Bites | Keep WorkerStartRpc untouched |
| Tests | Bites | Red without capability, then observed exact send and failures |
| Classes | Inert | |
| Simple design | Bites | Keep renderBrief and one state machine |

## Clean Architecture against worker admission

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency direction | Bites | worker-start imports crew/brief only inward |
| Circles | Bites | Crew owns policy, Codex owns native observations, existing RPC owns transport |
| Data crossing | Bites | Use SessionRef and plain observation values |
| Humble object | Bites | Inject a reader, no installed discovery |
| Policy vs detail | Bites | Keep selection in managedPicks |
| Cohesion REP CCP CRP | Bites | Group capability with worker-start, isolate receipt |
| Coupling ADP SDP SAP | Bites | No crew imports of native modules |
| Screaming architecture | Bites | Use existing worker-start and brief homes |
| Tests outermost | Bites | No fixture imports into production |

## SOLID against worker admission

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | The overseer assigns, worker confirms tools, adapter verifies evidence |
| OCP | Bites | Installed reader can later implement WorkerStartPorts |
| LSP | Bites | A failed reader cannot silently select receipt delivery |
| ISP | Bites | Receipt and PR launches need no new capability |
| DIP | Bites | Inject through WorkerStartPorts as with read at worker-start.ts:26 |

## DDD against worker admission

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Owned means controlled turn only |
| Entity vs value | Bites | WorkerReservation identity survives failed observation |
| Invariant owner | Bites | Native adapter checks the session, worker checks actual delegates |
| Aggregate | Bites | Only recoverWorkerLaunch updates saved ownership |
| Cross-aggregate | Inert | |
| Repository | Bites | No second reservation store |
| Factories | Bites | Extend scheduleFixture in a dedicated test |
| Services vs policy | Bites | Reuse workerAuthority, no second scheduler |
| Events | Inert | |
| Context and kernel | Bites | Keep BriefRequest host-neutral |
| Anti-corruption | Bites | Check identity, nonce and slot count in the adapter |
| Published language | Bites | Preserve deliveryInput and first JSON line |
| Specification | Bites | One admission decision before send |
| Pure assertions | Bites | Compare the copied binding with isDeepStrictEqual |

## Guard and test deltas

tests/codex-worker-start.test.ts:14–42 proves owned delivery even without delegation. tests/real-git/tripwire.ts:5–19 detects Git, not host discovery. Neither proves actual reviewer capacity. Add explicit recorded missing, stale, mismatched and insufficient evidence, scope drift, lost receipt and replay assertions. Keep dispatch below 50 lines by moving the observation into a small function. No new real Git collection or changes to guards.

## Amendments

1. Add a narrow optional observation port to WorkerStartPorts, required for a scoped execute. Check a fresh challenge for the specific saved session and assignment, inherited settings, read-only independent delegation and at least three concurrent seats reusable after recon. Bound waiting and recheck empty root and leased plan before sending. No second turn or retry.
2. Send a single conditional phase brief. Preserve exact skill, checkout, release, key and canonical rules. Require actual recon, owner preflight and three to five independent reviewers before implementation. Legacy unscoped delivery gives no execution authority. Keep receipt-only and babysitting separate.
3. Exercise the existing start and reservation path through typed recording ports. Prove the worker handoff separately from installed acceptance. Leave world-schedule.ts:82–89 port forwarding and managed-tick.ts:89–104 reason propagation with the serialized owner.

## Defaults applied

Use three concurrent seats after recon ends, the minimum independent council. No new policy store, trust change or installed probe. No shared ledger writes under this assignment.

## Forks for you

None.
