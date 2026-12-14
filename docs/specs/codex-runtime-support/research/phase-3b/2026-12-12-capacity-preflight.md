# Phase 3b preflight · 2026-12-12

## Findings that change the plan

1. runtime/codex/crew-registry-read.ts:103–122 invokes paired refresh before inspecting durable state. Substituting a roster alone cannot prove no forbidden calls. Require a fresh injected sample and decline missing evidence before any native callback.
2. crew-registry-capacity.ts:96–135 only discovers foreign repositories via live paths. A complete snapshot alone misses quiet reservations. Enumerate explicit machine inventory and validate reservation documents directly.
3. crew/worker-authority.ts:72–105 and runtime/codex/crew-worker-read.ts:89–112 consume projected totals. Resolve sources in shared policy before projection. Keep paired board/writer checks unchanged. crew/managed-run-capacity.ts:10–29 adds a lock missing from direct reserveWorker tests.
4. tests/worker-capacity.test.ts:14–59 and tests/worker-receipt-fixture.ts:43–47 rely on the older paired trial call. Isolate from registry admission. tests/real-git-allowlist.test.ts:31–53 excludes new Git roots. Use a disposable local-only integration check in .git, leaving guards intact. Fast tripwire cannot detect a forbidden native call. Check recorded attempts even on refusal.
5. Baseline length 209/135/132/205 per recon. Split inspectCapacity at :96–209 into location, matching and accounting functions. Separate test scaffolding. No database or network extraction required. No repo rules or persona library found. House Result and existing locks take priority over exceptions and eventual consistency.

## Clean Code against capacity

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Distinguish CapacityInventory from observed sessions at read:109 |
| Functions | Violated, fix here | Split inspectCapacity into single-level operations, avoid flags |
| Comments | Bites | Retain the idle-root reason at capacity:145 |
| Objects and data | Bites | Keep observations plain like runtime/sessions.ts:18 |
| Errors | Bites | Return pending or Result at read:132 |
| Boundaries | Bites | Preserve raw row cardinality at capacity:53 |
| Tests | Bites | First red on read:68 absence, then prove leased behavior |
| Classes | Inert | |
| Simple design | Bites | Reuse reservations.ts:99 slot calculation |

## Clean Architecture against capacity

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule | Bites | worker-authority imports identity, no native reader |
| Circles | Bites | policy in crew, filesystem and roster in runtime |
| Boundary values | Bites | SourceCoverage and SessionRef cross read:122 |
| Humble object | Bites | Inject sample at registryReader |
| Policy and detail | Bites | Keep disk reads in reservations helper in capacity |
| REP, CCP, CRP | Bites | Same release, no new shared provider for read:103 |
| ADP, SDP, SAP | Bites | Avoid back-edge from worker-authority to registry |
| Screaming architecture | Bites | Keep machine capacity in existing files |
| Tests outermost | Bites | No imports from tests in registry |

## SOLID against capacity

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Runtime supplies facts, overseer enforces authority:72 |
| OCP | Bites | Unknown extra source holds pending qualified adapter |
| LSP | Bites | Both observation outcomes use Result |
| ISP | Bites | Inventory requires no worker control at read:103 |
| DIP | Bites | Keep Runner and typed read port, no system runner |

## DDD against capacity

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Use verified-absent and unavailable from sessions:18 |
| Entity and value | Bites | Compare sessionKey, not raw IDs at capacity:154 |
| Invariant owner | Bites | Authority counts foreign, reservations.ts:112 adds local |
| Aggregate | Bites | Preserve document validation at reservations-document.ts:65 |
| Cross-aggregate | Bites | Immediate machine lock at managed-run-capacity:16 is mandatory |
| Repository | Inert | |
| Factories | Bites | Extend registryFixture through a typed test helper |
| Service and policy | Bites | workerAuthority remains the refresh policy |
| Events | Inert | |
| Context | Bites | No writer-pair change under capacity |
| Anti-corruption | Bites | Reject dropped roster rows at capacity:54 |
| Published language | Inert | |
| Specification | Bites | Reuse machineFree in reservations.ts:112 |
| Pure assertions | Bites | Test source policy without host I/O |

## Amendments

1. Add a sample-bound CapacityInventory with positive completeness, machine, configured sources, per-repository durable participation (claims, registrations, launches, outstanding work) and SourceCoverage. Require exact repositories, sources, observed sessions and explicit roster evidence when participating. Reject conflicts, inaccessible documents or omitted evidence. No default native refresh or installation. In crew/worker-authority.ts validate sources as plain data before aggregating. Use a supplied observation in crew-registry-read.ts. Keep existing paired trial separate from registry, never its fallback. Consider sessions/agents.ts:27 as paired adapter only for that old direct trial, preserving strict checks and canned test interception.
2. Enumerate foreign common directories even without live jobs, join qualified sessions once, hold unaccounted jobs, retain unknown execution occupancy. Preserve controller checks and generation from 4de553d3. No multi-worker status import.
3. Test absence, unavailability, omission, conflicts, changed sample and occupied machine with a recording Git-only runner. Require fresh registry reads inside reserveOnMachine, unchanged bytes on refusal, a single slot on success. Use local fixtures, audited fast gate and typecheck.

## Defaults applied

Require explicit inventory on the private registry path. Unadapted installed callers remain pending. Keep the historical paired receipt-only trial separate.

## Forks for you

None. Shared ledger and caller changes are reserved for the serialized owner.
