## Findings that change the plan

1. The initial phase list misses installed-selection.ts:18–83 and paired-operations.ts:92–119. A forwarded callable loses preparation and project pinning cannot run on an empty host map. Use the explicit prepared entry, with a completed-round callback. References relative to skills/spec/tools/runtime/codex at INT3 and the reviewed recovery tip.
2. peer-selection.ts:40 reaches installation from inside a receipt. Use the saved floor and peerEntry at peer-selection-proof.ts:78–125 to qualify the receipt and defer the peer workspace catalog until participation succeeds. Keep its root and version check.
3. active-capture.ts:253,440 spends a Codex read independently. Check durable requirements before effectful receipts and writer bootstrap where a native snapshot is available. Separate upstream native identity and turn verification from the writer catalog proof.
4. cycle-readers.ts:49–76 consumes pending steps. Evaluate once before catalogs and revalidate without advancing. Keep paired-operations-scope.ts:18–39 locked exceptions. Preserve post-read lease, mirror and claim checks in writer-relocation.ts:31–58.
5. tests/real-git/tripwire.ts:5–12 covers Git only. Negative results in tests/paired-cleanup.test.ts:5–29 cannot establish ordering. Record both runner traces on actual forwarding, including re-entry.

## Clean Code against writer forwarding

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Names | Bites | Keep prepareHost distinct from readInstallation at writer-host.ts:107 |
| Small functions | Bites | Extract journal at native-claim-recovery.ts:48–168 first |
| One thing | Bites | Split pinning from inventory at paired-operations.ts:110 |
| One abstraction level | Bites | installation-rpc.ts:27 keeps socket lifetime |
| Arguments | Bites | Group workspace inputs at cycle-readers.ts:161 |
| Flag parameters | Bites | No exclusion flag at installed-selection.ts:13 |
| Side effects | Violated, fix here | Defer marketplace at peer-selection.ts:40 |
| Command and query | Bites | Do not replay advance at cycle-readers.ts:52 |
| Comments | Bites | Document why the floor cannot replace peer installation at peer-selection.ts:40 |
| Data structures | Bites | Clone host selections at writer-host.ts:120 |
| Demeter | Inert | |
| Anti-symmetry | Inert | |
| Errors | Bites | principles §15 Result wins over exceptions at writer-pair.ts:223 |
| Null | Inert | |
| Special cases | Inert | |
| Third-party boundary | Bites | Use existing AsyncRunner at ../claude/installation.ts:50 |
| TDD | Bites | Empty trace before retry at tests/installed-selection.test.ts:87 |
| One concept | Bites | Separate lease and startup tests at tests/paired-operations.test.ts:21 |
| FIRST | Bites | tests/stub-runner.ts:25 has no fallthrough |
| Classes | Inert | |
| Simple design | Bites | Reuse writerParticipation at ../writer-participation.ts:85 |

## Clean Architecture against writer forwarding

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Dependency | Bites | Keep native imports out of ../writer-participation.ts:85 |
| Four circles | Bites | Participation policy, writer-pair.ts:142 orchestration, installed-selection.ts:18 adapter, installation-rpc.ts:27 detail |
| Plain data | Bites | Preserve WriterSourceEvidence at writer-pair.ts:15 |
| Humble object | Bites | Inject catalog doubles at installed-selection.ts:14 |
| Policy and detail | Bites | Do not move writerPin into installation-rpc.ts:27 |
| REP | Inert | |
| CCP | Bites | Keep delayed version checks with installed-selection.ts:43 |
| CRP | Bites | Leave paired-page.ts:69 display independent |
| ADP | Bites | Preserve type-only import at writer-host.ts:11 |
| SDP | Inert | |
| SAP | Inert | |
| Screaming architecture | Inert | |
| Outer tests | Bites | Test installedSelection at tests/installed-selection.test.ts:91 |

## SOLID against writer forwarding

| Rule | Verdict | Concrete consequence |
|---|---|---|
| SRP | Bites | Package maintainers own writer-host.ts:68, operation owners pin at paired-operations.ts:110 |
| OCP | Bites | Let cleanup approval decorate completion at paired-cleanup.ts:93 |
| LSP | Bites | Preserve standalone callable for paired-page.ts:69 |
| ISP | Bites | Require ProjectWriterPort at writer-pair.ts:201 |
| DIP | Bites | Reuse managedWriterPort at writer-project.ts:129 |

## DDD against writer forwarding

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Language | Bites | Verified absence still holds the pair at ../writer-contract.ts:45 |
| Entity and value | Bites | sameSession at installed-selection.ts:59 |
| Invariant owner | Bites | Keep holder qualification at ../writer-participation.ts:63 |
| Aggregate | Inert | |
| Across aggregates | Inert | |
| Repository | Inert | |
| Factories | Bites | tests/runtime-claim-factories.ts:9 |
| Services and policies | Bites | Keep restart in installed-restart.ts:25 |
| Events | Inert | |
| Context and kernel | Bites | Preserve snapshot occupancy at writer-pair.ts:164 |
| Anti-corruption | Bites | Keep raw catalog decoding at ../claude/installation.ts:31 |
| Wire language | Inert | |
| Specification | Inert | |
| Pure assertions | Bites | Reuse writerPin at paired-operations-scope.ts:41 |

## Amendments

1. Incorporate the exact reviewed tip once, green split the journal, then fix forwarding as one related change. Keep support for explicit atomic fixture callers and standalone display.
2. Expose a reusable prepared round from writer-pair.ts, preserve prepareHost through installed, pin and cleanup decorations, and keep the configured RPC callback alive only during installation. Check inventory before selection, completed pin after late inventory, repeat on each refresh and retry. Reuse the existing participation policy for pre-receipt requirements. Validate peer floor evidence and delay its catalog. Require project evidence for staged relocation.
3. Run the recon Red plus missing inventory, unavailable and verified absence, valid mixed, pin, restart, refresh, late claim, recovery and cleanup traces. Use the unchanged fast gate with tripwire, focused, typecheck and disposable Git. Recheck guard copies and changed effects. Do not extend the oversized tests.

## Defaults applied

Keep the mixed contract closed even for isolated trials. Preserve direct reader semantics where no mixed operation is requested. No shared ledger or dispatch edits.

## Forks for you

None.
