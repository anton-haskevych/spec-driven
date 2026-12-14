## Findings that change the plan

1. The planning-only account in in-flight/phase-3.md:8 predates runtime/codex/interactive-receiver.ts:103–157. commands/launch.ts:27–58 already separates placement from arguments. Keep the existing private request and receipt flow. The two tasks need one delivery change, with no second entry.
2. At interactive-receiver.ts:150–157 pending loses acknowledgement and refusals lose their reason. Mirror launch/interactive-request.ts:40–50. Return the pre-send failure when no attempt exists. Keep pending tied to the original ID.
3. runtime/codex/interactive-port.ts:93–119 awaits native replies after trees/managed-state.ts:71–83. A peer can enter meanwhile. Interpose the last session read on the thread/read response before returning to the port. An await inside turn/start would leave stale lease and checkout checks at launch/interactive-adapter.ts:28–41.
4. tests/real-git/tripwire.ts:5–11 excludes the shared Git registration. tests/real-git-allowlist.test.ts:31–48 cannot prove receipt behavior. Run the selected cases separately. tests/interactive-receiver-cases.ts:27–94 already exceeds the function cap. Keep added scenarios separate and reuse the receiver fixture for reconciliation.

## Clean Code against explicit delivery

| Rule | Verdict | Consequence |
|---|---|---|
| Intention | Bites | Name pending.acknowledged per interactive-request.ts:46. |
| Distinctions | Bites | observed alone means receipt at interactive-receiver.ts:94. |
| Vocabulary | Bites | Preserve outcome-unknown in managed-terminal.ts:46. |
| Domain names | Bites | Use the existing InteractiveTarget at launch/interactive.ts:47. |
| Small functions | Bites | Isolate final read from ticket handling at interactive-receiver.ts:120. |
| Single job | Bites | Keep proof validation in terminal-proof.ts:52. |
| Abstraction level | Bites | Keep Git work outside result mapping at :153. |
| Few arguments | Bites | Group new check inputs per technical.md:213. |
| Flags | Bites | Test outcomes by name, avoid another flag at cases:18. |
| Side effects | Bites | No ticket before verification at receiver:130. |
| Command/query | Bites | Reconcile without replay at receiver:72. |
| Comments | Bites | Explain ordering around port:103 only. |
| Encapsulation | Bites | Use workspace.refreshSessions from managed-state.ts:36. |
| Demeter | Bites | No RPC internals in launch/managed.ts:51. |
| Data symmetry | Inert | |
| Exceptions | Bites | House principle 15 wins. Preserve Result failures at receiver:146. |
| Null | Bites | Ticket null is existing unknown turn at receiver:44. |
| Special case | Inert | |
| Third party | Bites | Use existing ProbeRpc at interactive-port.ts:17. |
| Learning tests | Inert | |
| TDD laws | Bites | Require missing acknowledgement failure in cases:46. |
| One concept | Bites | Separate late occupancy from lost reply at cases:96. |
| FIRST | Bites | Fresh repo per setup at crew-launch.git.test.ts:157–182. |
| Class size | Inert | |
| Class SRP | Inert | |
| Class cohesion | Inert | |
| Simple design | Bites | Preserve exact message comparison in launch-witness.ts:50–62. |

## Clean Architecture against explicit delivery

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule | Bites | Codex adapter calls shared coverage policy at runtime/writer-state.ts:61. |
| Four circles | Bites | Target stays data, managed launch orchestrates, receiver adapts, fixture records at cases:42. |
| Plain data | Bites | Keep managed-terminal-state.ts:25 schema unchanged. |
| Humble object | Bites | Exercise recording port at interactive-port-fixture.ts:21. |
| Policy vs detail | Bites | Reuse workspaces/owner.ts:4 for physical containment. |
| REP | Inert | |
| CCP | Bites | Keep acknowledgement next to reconciliation at receiver:150. |
| CRP | Bites | Consume only session and writer evidence per terminal-reconcile.ts:30. |
| ADP | Bites | Avoid importing continuation-entry.ts:5 back into receiver. |
| SDP | Bites | Host depends on runtime/identity.ts, never reverse. |
| SAP | Inert | |
| Screaming architecture | Bites | Use existing interactive-receiver.ts:103. |
| Outer tests | Bites | Keep Git in crew-launch.git.test.ts:182. |

## SOLID against explicit delivery

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Sender owns ticket, receiver supplies witness, controller verifies at receiver:60–100. |
| OCP | Bites | 3a selection changes stay outside receiver:103. |
| LSP | Bites | Keep host contract at interactive-port.ts:67. |
| ISP | Bites | Use ManagedTreeDeps.refreshSessions at managed-state.ts:36. |
| DIP | Bites | No live reader construction in policy at launch/interactive.ts:144. |

## DDD against explicit delivery

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | Receipt is observed at terminal-reconcile.ts:69. |
| Entity vs value | Bites | Reservation ID binds the target value at managed-terminal-state.ts:121. |
| Invariant owner | Bites | Port proves idle root at interactive-port.ts:58. |
| Aggregate | Bites | Preserve exclusive reservation at managed-terminal-state.ts:125. |
| Cross-aggregate | Inert | |
| Repository | Inert | |
| Factories | Bites | Reuse continuation-fixture.ts:24. |
| Services vs policies | Bites | Keep selection out of receiver:103. |
| Events | Inert | |
| Context and kernel | Bites | Use sessionKey as in terminal-reconcile.ts:60. |
| Anti-corruption | Bites | No raw RPC leakage beyond receiver:120. |
| Published language | Bites | Preserve text and skill pair at launch.ts:20. |
| Specification | Inert | |
| Side-effect-free assertions | Bites | Compare parsed input in tests, independent of launchPrompt at launch.ts:25. |

## Amendments

1. Preserve pending ID with acknowledged boolean and original no-ID refusal. Keep malformed contradictory replies held. Leave success exclusively to verified observation.
2. In recorded Codex execute delivery, refresh after native thread/read within the existing deadline. Use writerSessionRefusal, source-qualified identity, physical cwd and start directories. Allow only the freshly read idle root on target if present in the roster. Reject missing coverage, competitors and changed candidate before ticket. Return through the port's existing checks. Keep routing and selection separate.
3. Pin both acknowledgement states, replay, exact structured input, physical occupancy and rejection using the recon fixtures. Use a disposable quoted temporary root for the focused Git command. Existing tests cover stale loaded assets. No new Git file, guard, feature or shared registration.

## Defaults applied

Keep the standalone pending shape additive and scope the new send check to explicit Codex execute. Keep release checks pending under pr-opening.md:40–48.

## Forks for you

None. Ledger candidate for serialized owner only: finish asynchronous occupancy checks before the final synchronous send checks.
