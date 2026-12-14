# Owner preflight · Phase 3b · registry callers

## Findings that change the plan

1. The phase file omits caller integration. The authorized expansion covers all eight Git calls listed in recon. The sole source caller crew-registry.ts:21–50 has no trusted machine inventory. Eliminate that discovery path and keep the installed signature pending. Keep registryReader a working typed private capability. No activation.
2. Swapping arguments alone cannot restore the existing reconciliation scenarios. crew-delivery-recovery.ts:54–56 and crew-delivery-archive.ts:70–72 compare a reservation-derived run without scope against a scoped run. Bind membership to the generation at crew-registry-read.ts:116–120. Require exact scope for admission and prevent scope drift during recovery.
3. tests/crew-worker-lifecycle-git.ts:83–88 and crew-worker-setup-git.ts:152–157 invent empty responses to a command. Pass explicit paired fixture data with recorded non-Git attempts instead. Preserve the board gate in crew-worker-read.ts:89–99. The linked refusal at crew-registry-git.ts:45 must use a qualified reader too.
4. tests/real-git/tripwire.ts:3–12 cannot prove zero host effects. Registry catches exceptions at crew-registry-read.ts:161. Assert logs outside catches. Work only at registry calls in the oversized lifecycle file, reduce its lines. No split of unrelated tests. See recon for lengths. No new database, network or hidden setup.
5. crew-registry-read.ts:133–150 does project reads before the observation. Check supplied source participation before effects. Keep the lease and controller checks before returning authority. No weakening writer or selection checks.

## Clean Code against caller migration

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Name fixture for capacity, not command output at lifecycle:83 |
| Functions | Violated, fix here | Remove five-argument form from registryReader and share test factory |
| Comments | Bites | Explain why installedCrewRegistry holds |
| Data | Bites | Use CapacityReader and plain CapacityObservation |
| Errors | Bites | Keep house Result pending at registry-read:161 over exceptions |
| Boundaries | Bites | Runner records unexpected attempts in tests |
| Tests | Bites | Preserve stale and linked assertions at registry-git:45–52 |
| Classes | Inert | |
| Simple design | Bites | Reuse registryFixture and avoid extra discovery interfaces |

## Clean Architecture against caller migration

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule | Bites | worker-authority stays independent of native code |
| Circles | Bites | Registry adapts facts for workerAuthority |
| Crossing boundaries | Bites | Pass CapacityScope as data |
| Humble object | Bites | Inject current at registry-read:39 |
| Policy and detail | Bites | observedCapacity owns disk and roster reads |
| REP, CCP, CRP | Bites | Keep the paired test adapter in tests |
| ADP, SDP, SAP | Bites | No imports of tests or registry into crew |
| Screaming architecture | Inert | |
| Tests outermost | Bites | Keep git-repo out of the reusable factory |

## SOLID against caller migration

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Machine owner supplies inventory, controller supplies current |
| OCP | Bites | Another repository uses CapacityScope.repositories |
| LSP | Bites | No fake successful installed authority |
| ISP | Bites | No refreshWorkspace dependency at registryReader |
| DIP | Bites | Keep existing CapacityReader port |

## DDD against caller migration

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Distinguish complete from verified-absent in registry tests |
| Entity and value | Bites | Run generation pins scope through recovery |
| Invariant owner | Bites | validateCapacitySources owns coverage |
| Aggregate | Bites | Preserve reservationDocument validation |
| Cross-aggregate | Bites | House machine lock at managed-run-capacity:16 takes priority over eventual consistency |
| Repository | Inert | |
| Factories | Bites | Build typed test inputs from registryFixture |
| Services and policies | Bites | Use workerAuthority to verify generation |
| Events | Inert | |
| Context | Bites | No status or paired receipt changes |
| Anti-corruption | Bites | Keep strict roster decoding in crew-registry-capacity:46 |
| Published language | Inert | |
| Specification | Bites | Retain source check for requests at worker-authority:124 |
| Pure assertions | Bites | Assert scope drift with deterministic fixture data |

## Amendments

1. Require one dependency object in registryReader. Use an explicit missing-capacity case for the omission test. Hold installedCrewRegistry at entry with the same private call surface. Obtain the sample from the injected data port before Git. Verify coverage, machine and complete membership ahead of external reads using existing validation. Keep pinning, registered sources and rechecks.
2. Use a dedicated test helper pairedRegistry with a single explicitly configured disposable repository, both sources, explicit observed roster, registration and complete fixture facts. Reuse the existing live workspace per call, forward controller.current and Git identity, and record every non-Git attempt. Test the factory directly. Keep assertions including no mutation, lost delivery and recovery.
3. Include scope in the registry generation digest. Preserve strict scope equality for new reservations. For recovery without request and with no saved scope, require the same scoped generation and a policy check. Test mismatches and byte preservation. Keep the existing unknown-slot and cross-repository proofs.

## Defaults applied

Use the original paired coverage of the disposable Git fixtures. Keep exclusive Codex evidence in the existing focused capacity tests. No shared ledger edits.

## Forks for you

None.
