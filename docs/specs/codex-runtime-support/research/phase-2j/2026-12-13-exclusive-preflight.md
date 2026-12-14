# Rank 7 · Exclusive writer preflight · 2026-12-13

## Findings that change the plan

1. runtime/codex/paired-session.ts:122–201 already owns the plan snapshot, availableController and readback. Share that operation after independent admission. Never route the exclusive request to the mixed discoverer at line 222.
2. runtime/codex/crew-registry-read.ts:49–62 and crew/managed-world.ts:34–45 have different coverage rules. Project authority needs positive provisioning and native occupancy. It cannot certify a whole machine. Preserve V admission separately.
3. tests/fixtures/codex-lifecycle/joined-restart.ts:16–24 carries no writer. Detect the durable scope independently of injected ports. Missing or changed floor on resume must hold even with an otherwise matching controller.
4. runtime/codex/installation.ts:30–87 cannot distinguish coexisting packages on name alone. Require a unique owner of the exact loaded path plus independently checked revision. Leave unpinned reads strict.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names, comments | Bites | Name the scope for the disposable joined project in joined-controller.ts:94. |
| Functions, classes, simple design | Bites | Keep paired-session.ts:122 under its current file size by moving the common operation or narrowing the signature in place. |
| Objects, errors, boundaries | Bites | Return the existing pending refusal on uncertain scan.ts:14 evidence. |
| Tests | Bites | Check origin registration and native frames via crew-joined-start-git.ts:140. |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Direction, circles, plain data | Bites | runtime/writer-contract.ts:42 must not depend on Codex RPCs. |
| Humble edge, policy | Bites | Use scan.ts:14 and active-observation.ts:49 at the adapter boundary. |
| Cohesion, coupling, discovery | Bites | Keep lease verification in sessionBinding at commands/managed-board.ts:103. |
| Tests outside | Bites | Extend crew-joined-socket.ts:60 without patching production readers. |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Machine scheduler and project controller have separate authority at joined-controller.ts:41. |
| OCP, LSP | Bites | Leave pairing and restart strict at writer-contract.ts:42 and 158. |
| ISP, DIP | Bites | Narrow paired-session.ts:122 to consumed scope and pass only verified inputs. |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language, identity, value | Bites | Keep dispatch, run and writer generations distinct at joined-work.ts:89. |
| Invariants, aggregates, repositories | Bites | Preserve conditional record writes and independent readback at paired-session.ts:169–201. |
| Factory, domain policy, shared kernel | Bites | Reuse writer-state.ts:50 for exact job checks. |
| Wire, translation, specification | Bites | installation.ts:51 owns interpretation of marketplace metadata. |
| Events | Inert | |
| Pure assertions | Bites | Test ambiguity at tests/codex-installation.test.ts:65. |

## Amendments and defaults

1. Require explicit project provisioning bound to the private local origin, original joined record, common directory, candidate, named spec and existing trial generation. Validate local and advertised claims, jobs, registrations, worktrees, current native root and loaded inventory before installation checks. No inference from an empty list, flags or an injected provider.
2. Add a scoped floor for the original controller and assigned execute worker only. Activate under lease in JoinedCrew, never via paired activation or fabricated restart. Revalidate native and durable evidence across command restart, late writes, archive and release. Keep the public entry and capacity decisions separate.
3. Prove the first registration and signed ownership effects through the registered Git test, retaining paired fixtures. Test both changed evidence and a positive coexisting catalog. The fast Git tripwire in tests/real-git/fast-tier.ts:11 cannot detect other host invocations. Preserve writer-readiness-preload.ts and its exact assertions.

No product fork. Installed acceptance remains with O2.
