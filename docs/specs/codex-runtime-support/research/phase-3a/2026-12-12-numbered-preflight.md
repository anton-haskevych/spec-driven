# Phase 3a numbered execution preflight, 2026-12-12

## Findings that change the plan

1. The phase entry is accurate but selection already exists. launch/routing.ts:46–73,103–147 revalidates shown identity. launch/continuation-entry.ts:83–85 already compares the remaining route values inside a lease. Preserve both and explicitly check before invoking a recorder.
2. The two callers in launch/interactive-request.ts:155–164 and interactive-hold.ts:238–247 still supply native dependencies. Removing that calling convention breaks both. technical.md:173 requires removing receiver imports and mandatory environment from continuation-entry. Keep the compatibility assembly at the existing host-facing numbered-menu boundary until the serialized command owner injects delivery.
3. launch/managed-terminal.ts:76–89 has an attempted flag. runtime/codex/interactive-receiver.ts:103–147 catches exceptions without returning an attempt id. A generic failure must hold that row. launch/continuation-entry.ts:182–188 drops evidence on throw. Treat retries as explicit, retain state across attempts and recheck the original approval even when its sent rows disappear.
4. tests/real-git-allowlist.test.ts:15–35 traces helper imports and tests/real-git/fast-tier.ts:11–21 detects Git via PATH. Neither detects native discovery. Preserve the controller audit and inspect changed imports, including the compatibility assembly. tests/stub-runner.ts:8–17 fails without forwarding. Challenge the recon test with a thrown send and positive recovery, since a refusal-only stub could hide a broken path.

## Clean Code

| Rule | Verdict | Consequence |
|---|---|---|
| Names | Bites | routing.ts:36 name unsent separately from deferred and uncertain |
| Functions | Violated, fix here | continuation-entry.ts:141–189 at 49 lines. Separate approval, preparation and sends before growth |
| Comments | Bites | managed-terminal.ts:81–89 only explain why bare failures stay uncertain |
| Objects and data | Bites | routing.ts:41–43 copy pins, expose snapshots |
| Errors | Bites | core/result.ts:1 house Result wins over exceptions. Catch delivery throws per row |
| Boundaries | Bites | continuation-entry.ts:34 replace positional native types |
| Tests | Bites | continuation-entry.test.ts:9 exercise through recorder first |
| Classes | Inert | |
| Simple design | Bites | routing.ts:76–95 retain one parser and source selector |

## Clean Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule | Violated, fix here | continuation-entry.ts:5,176–181 remove direct receiver dependency |
| Circles | Bites | routing.ts:46 policy, continuation-entry.ts:141 application, numbered-menu.ts:59 host edge, tests outer |
| Crossing boundaries | Bites | interactive.ts:19–55 pass plain values |
| Humble object | Bites | interactive-adapter.ts:22–43 remains delivery detail |
| Policy versus detail | Bites | numbered-menu.ts:80–95 keep persisted receipts separate |
| REP, CCP, CRP | Bites | routing.ts:30–39 export the existing route and selection values |
| ADP, SDP, SAP | Bites | interactive-request-host.ts:26 keep reverse imports type-only |
| Screaming architecture | Bites | continuation-entry.ts:141 keep one entry |
| Tests outermost | Bites | continuation-fixture.ts:24 keep recorders in tests |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | routing.ts:46 user chooses, continuation-entry.ts:141 coordinates, phase 3 delivers |
| OCP | Bites | continuation-entry.ts:176 allow recorder without switching runtimes |
| LSP | Bites | managed-terminal.ts:87–89 preserve unknown replies |
| ISP | Violated, fix here | continuation-entry.ts:30–36 permit delivery without either native client |
| DIP | Violated, fix here | managed.ts:26–41 mirror injected operations |

## DDD

| Rule | Verdict | Consequence |
|---|---|---|
| Language | Bites | routing.ts:70 deferred rows wait for another menu |
| Entity versus value | Bites | routing.ts:103–129 number identifies displayed work within a menu |
| Invariant owner | Bites | routing.ts:132 keep assignment uniqueness there |
| Aggregate | Bites | continuation-entry.ts:142 one ordered selection owns receipts |
| Cross-aggregate | Bites | managed-terminal.ts:76–81 keep lease checks synchronous per house contract |
| Repository | Inert | |
| Factory | Bites | continuation-fixture.ts:24 reuse typed defaults |
| Services and policies | Bites | routing.ts:84 retain source policy |
| Events | Inert | |
| Context and kernel | Bites | interactive.ts:19 use InteractiveRequest |
| Anti-corruption | Bites | interactive-receiver.ts:103 keep wire protocol outside policy |
| Published language | Bites | numbered-menu.ts:152–178 no saved format change |
| Specification | Inert | |
| Assertions | Bites | continuation-entry.ts:85 compare exact remaining routes |

## Amendments

1. Export named route, menu and selection values from routing.ts. Pin originals. Keep checkedWorkspace and all-row checks. Inject a typed ContinuationPort for preflight and delivery with InteractiveRequest, assignment and checked workspace. Adapt existing callers at numbered-menu.ts without changing dispatch permissions or PR semantics.
2. Retain a private batch in memory, return copied evidence and an explicit single-use retry operation scoped to unsent routes. Include never-attempted tail and explicit unsent only. Refresh approval, caller, session coverage, source, installation, board, assignments and pending eligibility before retry and immediately before each launch. Preserve callback checks at the lease. No implicit rerun or menu rewrite.
3. Use the recon red plus post-ack rerank, thrown/unknown/bare errors, stale retries and repeated retry attempts. No Git fixtures necessary for injected policy. Keep files under 250 lines and functions under 50. No guard or shared ledger edits.

## Defaults applied

Recovery lives within one approved operation. Durable reservation and receiver reconciliation remain with phase 3. A new command or process still needs persisted authority.

## Forks for you

None.
