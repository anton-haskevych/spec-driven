# Findings that change the plan

1. Source coverage and project participation answer different questions. runtime/writer-participation.ts:85–117 needs two receipt sets but no catalogs. Resolve with the original receipts before installation. Never synthesize an observation from a session path.
2. runtime/codex/paired-operations.ts:92–119 needs the completed hosts inside its project callback. tests/writer-project.test.ts:140–164 requires the late project check. A global callback reorder would break valid mixed operations and miss a late claim.
3. runtime/codex/writer-pair.ts:130 falls back to live discovery. Require the supplied session reader. writer-host.ts:46–95 validates session rows too late. Check identity and the caller receipt before spending either catalog call.
4. runtime/codex/installed-selection.ts:18–48 wraps the host and paired-operations.ts:35–54 performs direct refreshes. Preserve existing explicit atomic mixed readers and report the wrapper migration to the serialized owner. No installed path may be inferred safe. All paths here are relative to skills/spec/tools.

## Clean Code against participation

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | Distinguish selections from installations at writer-host.ts:13. |
| Small functions | Bites | Split observe at writer-host.ts:58. |
| One responsibility | Bites | writer-pair.ts:91 owns ordering. |
| Abstraction level | Bites | Keep receipt checks in writer-host.ts:52. |
| Arguments | Bites | Group observation context at writer-pair.ts:91. |
| Flag parameters | Bites | No exclusive boolean at writer-pair.ts:32. |
| Side effects | Bites | Delay installation.ts:53. |
| Command/query | Bites | Do not mutate caller snapshots at writer-pair.ts:93. |
| Comments | Bites | Explain late claim check at writer-pair.ts:108. |
| Objects and data | Bites | Keep WriterSourceEvidence plain at writer-pair.ts:16. |
| Demeter | Inert | |
| Anti-symmetry | Inert | |
| Errors | Bites | House Result overrides exception preference per principles §15 and writer-pair.ts:155. |
| Null | Inert | |
| Special cases | Inert | |
| Boundaries | Bites | Keep AsyncRunner at installation.ts:50. |
| TDD | Bites | Assert trace before success cases at writer-host.test.ts:164. |
| One concept | Bites | Split failure and recovery checks at writer-host.test.ts:190. |
| FIRST | Bites | Use asyncStubRunner at stub-runner.ts:25. |
| Classes | Inert | |
| Simple design | Bites | Use writerParticipation at writer-participation.ts:85, no duplicate join. |

## Clean Architecture against participation

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule | Bites | Remove managed import at writer-pair.ts:11. |
| Circles | Bites | Existing domain join, pair application orchestration, host adapter and runner detail at writer-host.ts:59. |
| Plain boundary | Bites | Keep source-qualified receipts at writer-pair.ts:16. |
| Humble object | Bites | Isolate catalog IO at writer-host.ts:60. |
| Policy and details | Bites | Keep claim interpretation at writer-participation.ts:63. |
| REP | Inert | |
| CCP | Bites | Keep preparation with writer-host.ts:98. |
| CRP | Bites | No new dependency on crew capacity at writer-pair.ts:32. |
| ADP | Bites | Preserve type-only edge from writer-host.ts:11. |
| SDP | Inert | |
| SAP | Inert | |
| Screaming architecture | Inert | |
| Outer tests | Bites | Use writer-host.test.ts:49 factory. |

## SOLID against participation

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Host maintainers own receipt decoding, project owners own writerParticipation at writer-participation.ts:85. |
| OCP | Bites | Allow staged catalog observations at writer-host.ts:98. |
| LSP | Bites | Keep callable mixed-reader semantics for installed-selection.ts:39. |
| ISP | Bites | Preserve Required<WriterPairPort> at writer-project.ts:130. |
| DIP | Bites | Require explicit reader at writer-pair.ts:130. |

## DDD against participation

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Verified absence still cannot satisfy writer-contract.ts:45. |
| Value identity | Bites | Use sameSession at identity.ts:15. |
| Invariant owner | Bites | writerParticipation owns jobs at writer-participation.ts:63. |
| Aggregate | Inert | |
| Across aggregates | Inert | |
| Repository | Inert | |
| Factories | Bites | Use runtimeSession at runtime-claim-factories.ts:9. |
| Services and policies | Bites | No alternative mixed policy at ownership-entry.ts:27. |
| Events | Inert | |
| Context and shared kernel | Bites | Preserve session snapshot at runtime/sessions.ts:36. |
| Anti-corruption layer | Bites | CLI decoding stays in claude/installation.ts:31–58. |
| Wire language | Inert | |
| Specification | Inert | |
| Pure assertions | Bites | Check the resolved selection map before filtering at writer-pair.ts:113. |

## Guard and testability deltas

tests/real-git/tripwire.ts:5–12 only detects Git. The preload at tests/writer-readiness-preload.ts:9–26 applies only to its children. Check both catalog traces directly, including delayed cancellation and the second observation. Use existing injected runner and RPC. No test must invoke the implicit live fallback even during Red. File lengths and setups in recon stand. No new Git infrastructure. Controller G audit and INT1 verification apply to unchanged paths. Keep the fixed matcher and preload intact.

## Amendments

1. Require explicit sessions and exact complete coverage. Refuse missing, unavailable, ambiguous or verified-absent sources. Re-evaluate on every call and refresh.
2. Separate receipt preparation from catalog reads in writerHostReader. Return a callable with a typed prepare method carrying validated receipts and a delayed installation read. Have discoverWriterPair require project inventory for this staged reader and run writerParticipation before either installation. Never fall back after refusal. Preserve post-read participation, scope, package and restart checks. Atomic injected readers still require the complete mixed pair.
3. Test an unresolved job as proposed, plus unavailable receipts, refresh loss, fresh retry, cancellation cleanup, verified absence and valid mixed behavior. Record any shared wrapper edits needed for full composition separately. No feature activation.

## Defaults applied

Use a staged reader at the owned boundary. The existing mixed contract holds even for an exclusive trial. No new installation policy in the shared readiness adapter.

## Forks for you

None. Keep shared ledger and progress changes with the serialized owner.
