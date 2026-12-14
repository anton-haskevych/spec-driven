# Phase 2e joined edit preflight, 2026-12-12

## Findings that change the plan

1. The historical proof at tests/fixtures/board-action-proof.ts:14–55 only seeds data. It never exercises the missing route. Keep the two-phase seed, drop the cards and installed markers and prove behavior on a fresh origin. The current commands/managed-board.ts:61–112,186–215 needs no general changes.
2. runtime/codex/board-invocation.ts:43–55,177–198 binds a native host and accepts more than edits on reply. Even paired-plan.ts:145–151 reaches installed selection. Recover the private edit parser and dispatch with required injected authority. No generic reply, CLI, implicit approval, host factories or public dispatch.
3. commands/managed-plan-edit.ts:81,87–90 and sessions/stamp.ts:30–36 permit a missing stamp. For this entry require an existing matching registration on the live pinned record. Bind the reviewer to that actor and the exact resolved edit before letting managedBoard recheck the tip and writer under the lease. Do not silently refresh a stale request.
4. tests/real-git-allowlist.test.ts:32–75 and real-git/scan.ts:9–20 exclude fixtures from collection. The fast tripwire cannot certify this proof. runtime-boundaries.test.ts:8–23 walks shared roots, not native adapter behavior. Check actual imports, run a dedicated injected Git check and report the registration gap. No guard changes.
5. tests/managed-plan-remote.ts:17–55 checks a direct write and stamp. That misses a registration mistaken for authorship. Require context/plan-author.ts:22–64,74–101 on the live plan before and after removal, plus full ref and host in the edit commit.

House rules first. Use typed results as in commands/managed-board.ts:59–92 over exception-driven business control. Preserve atomic plan plus stamp per sessions/stamp.ts:72–90 over eventual consistency between those documents. No new persistent model. Existing files stay unchanged, including the 215-line command and 237-line paired session. New files under 250 lines, functions under 50 lines with at most four arguments.

## Clean Code against the edit

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Names and distinctions | Bites | boardActionRoute identifies the edit, runBoardAction applies it. |
| Small single-level functions | Bites | Separate resolution from read and effect in board-action.ts. |
| Arguments and flags | Bites | Pass an explicit pin and ManagedBoardDeps, no activation flag. |
| Side effects and query separation | Bites | boardActionRoute stays pure. No automatic end. |
| Comments | Inert | |
| Objects and data | Bites | Use JoinedPlan and plain SessionActor values. |
| Errors and special cases | Bites | Return a refusal on bad input and preserve managedBoard failures. |
| External boundaries | Bites | Git is behind Runner and recordPortsOf. |
| TDD and independence | Bites | Refusing stub for behavioral red, fresh repo for boardActionChecks. |
| Classes | Inert | |
| Simple design | Bites | Delegate to resolveEdit instead of another selector implementation. |

## Clean Architecture against the edit

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Dependency direction | Bites | runtime/codex imports commands/managed-board, never the reverse. |
| Circles | Bites | Adapter translates argv, managed plan owns policy, record owns persistence, tests own infrastructure. |
| Plain boundaries | Bites | TaskEditScope carries values, no runtime client. |
| Humble object | Bites | Pure routing and injected approval isolate runBoardAction. |
| Policy versus detail | Bites | pinnedPlan retains protected-work rules. |
| REP | Inert | |
| CCP | Bites | Keep the edit and its input validation together. |
| CRP | Bites | No unrelated action table from historical board-action.ts:51–83. |
| ADP | Bites | No board-action import from coordination-request.ts. |
| SDP | Bites | Depend on established ManagedBoardDeps. |
| SAP | Inert | |
| Screaming architecture | Bites | Put trial setup only in tests/fixtures/board-action-proof.ts. |
| Test boundary | Bites | No test imports in runtime code. |

## SOLID against the edit

| Rule | Verdict | Concrete consequence |
|---|---|---|
| SRP | Bites | Caller selects and approves. managedBoard controls writing. Tests observe. |
| OCP | Bites | A future move operation in resolveEdit must remain refused here. |
| LSP | Bites | Injected runner preserves real Git failure status. |
| ISP | Bites | Require only the existing writer deps plus the approval callback. |
| DIP | Bites | No call to bindBoardInvocation or installed selection. |

## DDD against the edit

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Language | Bites | Task text edit differs from tick, claim and session end. |
| Entity and value | Bites | Use task ID within a phase and SessionActor rather than display name. |
| Invariants | Bites | resolveEdit selects, pinnedPlan and verifyWriter enforce. |
| Aggregate | Bites | One record commit contains spec, phase and stamp. |
| Cross-aggregate | Bites | Separate end uses commands/session.ts:62–81. |
| Repository | Bites | readPlansAt and managedBoard share the record adapter. |
| Factories | Bites | Use phaseDoc, joinedDocs, runtimeSession and repoWithOrigin. |
| Services and policies | Bites | Reuse canStamp and the existing lease. |
| Events | Inert | |
| Context and kernel | Bites | Preserve qualified refs across the runtime boundary. |
| Anti-corruption | Bites | Reject extra actions before any read. |
| Published language | Bites | Use parseCoordinationRequest for the current update edit syntax. |
| Specification | Inert | |
| Pure functions and assertions | Bites | Assert exact operation, peer blob, refusal and history via boardActionChecks. |

## Amendments

1. Recover only scoped or unique edit parsing in runtime/codex/board-action.ts. Require a live, unqueued joined record matching a supplied expectedTip and generation. Use resolveEdit, never native dispatch.
2. Pass a cloned TaskEditScope containing checkout, registered actor, prior task, plan version and exact operation to an injected authorization callback. Require explicit success with an unchanged scope and initiating identity. Use managedBoard to execute against the original pin. Keep session lifecycle explicit through existing managedBoard register and end.
3. Start with a rejecting stub and the scoped edit assertion in tests/board-action.test.ts. Challenge malformed and ambiguous requests. Use tests/board-action-remote.ts with type-only TestRepo and tests/fixtures/board-action-proof.ts as a fresh-only caller. Verify denied and altered approval, v1 to v2, stale refusal, both actors, peer preservation, clean worktree, stable main and no queue. Run directly with isolated file-only Git. Keep shared test registration for the serialized owner.

## Defaults applied

Use two synthetic Codex sessions on one source and one disposable checkout, with distinct native IDs and a shared Git author. This makes registration identity observable even when the user name matches.

## Forks for you

None. Shared ledger and plan edits are excluded. Group O installed and full release checks remain pending.
