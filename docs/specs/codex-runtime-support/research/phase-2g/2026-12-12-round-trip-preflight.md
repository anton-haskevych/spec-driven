# 2g preflight · 2026-12-12

## Findings that change the plan

1. The spec names record/write.ts, but its lines 28–53 already reject incompatible layouts and guard each push. The gap is after that boundary at commands/managed-export.ts:169–199,249–262. A second preview of the current plan cannot work after deletion. Review the original pinned plan and verify its exact transition.
2. The file snapshot cannot reproduce attributed ticks (plan/export.ts:27–33 and runtime/codex/unjoin-guard.ts:49–65). Round-trip an original checked item with evidence and a separately approved v2 edit. Check branch tick import separately, retaining the stricter guard.
3. The first proposed test needs a real behavioral red before adding any new symbol. Assert completed cleanup after lost deletion reply using the existing retry, then replace that retry with a separately authorized recovery. Retain a negative stale retry. Use a standalone Git-only fixture because tests/join-command.git.test.ts:51–83 is mixed. tests/real-git-allowlist.test.ts:66–75 and tests/real-git/tripwire.ts:5–11 cannot verify a fixture run. No guard changes.

House rules from skills/spec/principles.md and technical.md:38–54,209–213 win. Use Result over throwing for refusal. Keep uncertainty held across systems, even though normal eventual consistency permits convergence later. No new shared ledger edits under this assignment.

## Clean Code against unjoin recovery

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Names and distinctions | Bites | recoverUnjoin in commands/managed-join.ts:182 complements managedJoin. Distinguish removal from stamp end. |
| Small functions, one level and arguments | Bites | Leave existing execute at managed-join.ts:123 alone. Cap new functions below 50 lines and four arguments. |
| Side effects and query separation | Bites | previewExport at managed-export.ts:147 must precede effects. |
| Comments | Inert | |
| Objects, data and Demeter | Bites | Use RecordView at record/view.ts:7, no direct blob parser. |
| Errors, null and special cases | Bites | Result at managed-join.ts:46 conveys a hold, never success by default. |
| Libraries and learning tests | Bites | isDeepStrictEqual as at managed-join.ts:58, no custom hash or diff parser. |
| TDD, one concept and FIRST | Bites | Exercise real origin loss separately from policy tests per tests/managed-export.test.ts:184. |
| Classes | Inert | |
| Simple design | Bites | Reuse existing session and record primitives at managed-export.ts:179–193. |

## Clean Architecture against unjoin recovery

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Dependency direction | Bites | Inject the published snapshot check of runtime/codex/export-request.ts:98–109 into the command. No native imports. |
| Four circles | Bites | Record documents, plan verification, managed command, Git through record/ref.ts:24. |
| Boundary data | Bites | Keep original ExportScope from managed-export.ts:38–44. |
| Humble object | Bites | Use recordPortsOf at core/git-seams.ts:30 to inject lost reply. |
| Policy vs detail | Bites | plan/phase-writer.ts:58 remains responsible for writable authority. |
| REP | Inert | |
| CCP | Bites | Keep recovery at the managed join seam, managed-join.ts:62. |
| CRP | Bites | Require just the unjoin guard from managed-export.ts:52. |
| ADP | Bites | No upward imports in phase-writer.ts:1–20. |
| SDP | Bites | Depend on record/view.ts:7. |
| SAP | Inert | |
| Screaming architecture | Bites | Explicit recovery beside managedJoin at managed-join.ts:182. |
| Outer tests | Bites | Mirror tests/fixtures/board-action-proof.ts:30–53. |

## SOLID against unjoin recovery

| Rule | Verdict | Concrete consequence |
|---|---|---|
| SRP | Bites | Writer authorizes, record proves, file owner checks drift per managed-export.ts:114–139. |
| OCP | Bites | Leave later board operations to managed-board.ts:115. |
| LSP | Bites | Interrupted push double must perform the push first per tests/managed-join-remote.ts:123–136. |
| ISP | Bites | Use Pick on existing JoinWriterDeps at managed-join.ts:37 if async runner unnecessary. |
| DIP | Bites | Inject sessions and package observations as writer-contract.ts:25–33 requires. |

## DDD against unjoin recovery

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Language | Bites | Report banner and temporary session as managed-export.ts:173–177 does. |
| Entity vs value | Bites | Compare the original actor including source and host, sessions/stamp.ts:30–37. |
| Invariant owner | Bites | previewExport owns safe paths at managed-export.ts:60–86. |
| Aggregate boundary | Bites | Only specs/name and original temporary stamp per record-export.ts:66–78. |
| Cross-aggregate consistency | Bites | Keep banner until both record commits verified per managed-export.ts:182–198. |
| Repository | Bites | Reuse record/ref.ts:24. |
| Factories | Bites | tests/join-fixtures.ts:6–30 supplies real Markdown. |
| Service vs policy | Bites | Keep the exact transition check testable with tests/fake-record.ts:12. |
| Events | Inert | |
| Context and shared kernel | Bites | Reuse sessions/session-doc.ts actor and path. |
| Anti-corruption layer | Inert | |
| Published language | Bites | Require current layout per record/layout.ts:3. |
| Specification | Inert | |
| Pure assertions | Bites | Compare every unaffected blob version via record/view.ts:7–12. |

## Amendments

1. Add a private recoverUnjoin command to commands/managed-join.ts. UnjoinRecovery binds original standalone ExportScope, planVersion, origin key, removal SHA and optional already-ended SHA. Require fresh explicit approval, lease, pair, complete refresh, live default and record refs, clean index and matching files, mandatory published snapshot guard. Re-run previewExport on original tip. No raw dispatcher, shared registration or installed clients.
2. Put transition validation and guarded finalization in plan/phase-writer.ts with plain data, RecordPort and injected lease guard. Verify sole-parent removal, exact selected deletions, original writer stamp and unchanged survivors. End only the exact temporary stamp with version and tip guards if still present. Verify the cleanup child, then compare-and-replace only the exact bannered progress file. Hold on any uncertainty. No general replay or record/write.ts edit.
3. Use the amended red above. Prove active and already-ended recovery, stale versions, changed local work, unrelated card identity, preserved evidence and restored file authority. Use private managed join, tidy, board action and export, plus branch import policy. Keep runtime-boundaries.test.ts:10–22 in perspective. Its policy scan excludes plan and commands, so inspect dependencies directly.

## Defaults applied

Limit recovery to a provable standalone published snapshot and exact record chain. Other histories stay held.

## Forks for you

None.
