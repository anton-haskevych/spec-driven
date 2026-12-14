# 2r · Combined receiver personal preflight

## Findings that change the plan

1. The pending reservation must count as an occupied writer before ordinary discovery. Only exact witnessed recovery can do this. Keep writer-project-local.ts:39–43 unchanged.
2. The historical challenge and selected execution have distinct evidence. Keep confirmedRequest at interactive-request.ts:210 and the original challenge checks at lines 99–109. Reuse the read-only receiver path. Check the parsed actor runtime, spec and phase before any host witness and compare the entire attempt before consumption.
3. The native first-turn receiver cannot borrow the later history path in interactive-receiver-history.ts:53–67. Use the existing witnessed execution binding and verified ready marker for that turn only. Retain older-turn completion and authority checks.

| Clean Code | Verdict | Consequence |
|---|---|---|
| Names, functions and simple design | Bites | Keep the stage decision local to confirmedRequest at interactive-request.ts:218 |
| Errors and boundaries | Bites | Retain pending on missing proof at interactive-controller-run.ts:90 |
| Tests | Bites | Keep tests/interactive-request-cases.ts:343 intact and extend selected-launch-cases.ts:7 |
| Classes and comments | Inert | |

| Clean Architecture | Verdict | Consequence |
|---|---|---|
| Dependencies, policy, boundaries and coupling | Bites | Use HeldReceiver.read at held-receiver.ts:44 and keep host observation inside adapters |
| Cohesion and tests | Bites | Exercise actual copied controller and coordination command at selected-launch-fixture.ts:65 |
| New layers | Inert | |

| SOLID | Verdict | Consequence |
|---|---|---|
| SRP and OCP | Bites | Scope the legacy caller at interactive-request.ts:218 without changing ordinary admission |
| LSP, ISP and DIP | Bites | Reuse bindNativeStep at native-step.ts:46 with the existing witnessed source |

| Domain | Verdict | Consequence |
|---|---|---|
| Identity, invariants and transition | Bites | Compare the stored attempt and qualified actor at interactive-receiver.ts:84–109 |
| Repository, wire and translation | Bites | Retain existing execution proof bytes at interactive-request-approval.ts:58–68 |
| Events | Inert | |

## Amendments and defaults

Exercise the real registered progress path and retain all existing timeouts, negative checks, claim and release behavior. No general writer exemption or fabricated reply. Use the prior two failing runs as the historical regression. No product forks.
