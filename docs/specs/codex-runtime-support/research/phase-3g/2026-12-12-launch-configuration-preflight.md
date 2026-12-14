# Phase 3g · Personal preflight · 2026-12-12

## Findings that change the plan

1. The listed entry files alone cannot change the receipt. C/worker-dispatch.ts:66–82 would forward an unwitnessed turn if the old callback disappeared. Prepare the exact intent explicitly and keep socket acceptance separate.
2. The installed registry at C/crew-registry.ts:6–13 is closed. C/probe.ts:39–70 measures discovery only. Carry independently verified, configuration-bound evidence at the trusted installed boundary. Never infer it from CLI version, a controller's own tools or a child count.
3. The proposed first case must populate both snapshots. C/crew-worker-read.ts:81–110 and C/crew-registry-read.ts:126–166 read them separately. Test observed ownership conflicts and exact capacity in addition to counting sends. The tripwire in tests/real-git/tripwire.ts:4–18 observes Git only. Preserve 850ef0a7 and audit native effects separately.

Paths as in the adjacent recon. House rules from skills/spec/principles.md take precedence, including typed result values and small adapters.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Distinguish support from dispatch in worker-qualification.ts. |
| Functions | Bites | Remove the asynchronous reviewer challenge from worker-start.ts:162. |
| Comments | Bites | Explain legacy evidence at worker-dispatch.ts:87. |
| Data | Bites | Persist digests, never raw settings. |
| Errors | Bites | Report unsupported and unavailable separately per runtime/capabilities.ts:7. |
| Boundaries | Bites | Validate settings at worker-start-native.ts:56. |
| Tests | Bites | Observe sends in crew-worker-dispatch.test.ts:72. |
| Classes | Inert | |
| Simple design | Bites | Keep machine.ts:4 authoritative. |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency | Bites | managed-tick.ts:90 stays host independent. |
| Circles | Bites | Source binding belongs in crew-worker-host.ts:93. |
| Data | Bites | worker-dispatch.ts:37 binds exact reservation and input. |
| Humble object | Bites | Record external reads only in installed tests. |
| Policy | Bites | managed-tick-picks.ts:129 uses shared six-slot rule. |
| Cohesion and coupling | Bites | Avoid importing review orchestration into crew policy. |
| Screaming architecture | Inert | |
| Tests outside | Bites | No fixture dependencies in crew-worker.ts. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Controller approval, runtime support and send evidence have separate owners in worker-lifecycle.ts. |
| OCP | Bites | worker-schedule.ts:4 keeps the existing adapter. |
| LSP | Bites | worker-reconnect.ts:151 accepts historical records without granting a new launch. |
| ISP | Bites | Recovery needs no capability reader. |
| DIP | Bites | Use trusted evidence at crew-worker-read.ts:22, never an argument from the phase text. |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | crew/brief.ts:30 describes actual reviews. |
| Entity and value | Bites | SessionRef identifies the worker, configuration describes a launch. |
| Invariants | Bites | reservations.ts:101 owns admission. |
| Aggregate | Bites | Keep run generation stable for old owned work. |
| Cross aggregate | Bites | Preserve the shared lease in managed-run-capacity.ts:10. |
| Repository | Inert | |
| Factory | Bites | Use typed crew-delegation-fixture.ts values. |
| Services and policies | Bites | No scheduler in the adapter. |
| Events | Bites | probe-rpc.ts:117 records the outgoing frame. |
| Context and shared kernel | Bites | Respect identity.ts source equality. |
| Translation | Bites | Keep native settings in C. |
| Published language | Bites | Decode old .qualification strictly. |
| Specification | Inert | |
| Pure functions | Bites | Compare immutable configuration values. |

## Amendments

1. In C/worker-qualification.ts match a trusted, prior independent read-only delegation with inherited settings to the current root launch profile. Include actor, source, machine, versions, launcher, plugin revision, model, permissions, tools and evidence generation. Reuse only verified support until drift or contradiction. Recheck current facts before dispatch. Never manufacture native evidence. Temporary shortage retains support and requires actual review in the owned session.
2. Wire through installed authority, lifecycle and world scheduler. Bind a separate versioned intent to the exact reservation, root and input, then require accepted frame and turn readback. Keep legacy recovery strict. Maintain current ownership, permission and decision gates. Leave both independent holds in place.
3. Exercise actual installed application functions with recording infrastructure, loss/restart and tampering, helpers and machine cap, small crew, changed configuration and real review instructions. Ignore only verified helper relationships, never an independent assignment or checkout competitor. Count local slots once in selection and recheck.

## Defaults applied

Keep capability evidence with the trusted launch authority. Do not create a global user cache.

## Forks for you

None.
