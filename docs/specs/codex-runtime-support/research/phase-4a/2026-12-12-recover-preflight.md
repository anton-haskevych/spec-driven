# Phase 4a · Owner preflight · 2026-12-12

## Findings that change the plan

1. The phase file omits runtime/codex/planning-entry.ts:36–155. This is where seed-only orientation and capture checks live. Split setup, guarded write and approval handling before adding a branch. Keep the injected author boundary.
2. The later patch checks idea presence only on disk. runtime/planning.ts:202–219 covers prep files, excluding backlog paths. Check both idea paths against the original index and HEAD too. Reject unreadable state. Inspect the pinned pilot tree through staging as in planning-spin-off.ts:35–42.
3. ../prep.md:41–44 can treat a phases directory as prep. Give full specs precedence. Use planning-request.ts:70–97 for lens advice and preserve the exact question. Treat snapshot names as orientation only.
4. tests/real-git-allowlist.test.ts:33–75 excludes new real Git registrations and cannot prove host isolation. Shrink tests/pilot-workspace.git.test.ts:80–82 by moving its case list into focused tests. Use injected RPC and Git-only local runners. Leave historical installation and creation drivers out.

Paths relative to skills/spec/tools. House rules in ../principles.md:13–29,39–83 and the spec technical.md:209–213 apply. No checkout root guidance or scoped rules present. Existing Result values take precedence over throwing across the boundary.

## Clean Code against prep recovery

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Names | Bites | planning-entry.ts:64 canSaveBrief covers more than promotion |
| Small functions and abstraction | Violated, fix here | split enter at :62, :97 and :128 |
| Arguments and flags | Bites | planning-entry-local.ts:138 keep staged callback internal |
| Side effects and queries | Bites | :118 cleanBase precedes orientation, separate from commit |
| Comments | Bites | :164 explain starting tree during staging |
| Objects and data | Bites | planning-evidence.ts:9 pass PlanningScope |
| Errors and special cases | Bites | planning-entry.ts:32 return changed for uncertainty |
| Boundaries | Bites | core/git.ts:6 gitAt preserves runner isolation |
| TDD and FIRST | Bites | tests/planning-entry-cases.ts:13 use one fresh pair per case |
| Classes | Inert | |
| Simple design | Bites | planning-request.ts:73 reuse prepLenses |

## Clean Architecture against prep recovery

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Dependency rule | Bites | runtime/planning.ts:35 retains shared policy |
| Circles | Bites | planning-entry.ts:54 composes adapter and policy |
| Plain data crossing | Bites | planning-entry-local.ts:18 keep Edit internal |
| Humble object | Bites | planning-request.ts:70 renders guidance only |
| Policy and detail | Bites | planning-entry-local.ts:38 owns tree details |
| REP | Inert | |
| CCP | Bites | planning-entry.ts:63 seed and research precedence together |
| CRP | Bites | tests/planning-entry-cases.ts:13 no installed driver dependency |
| ADP | Bites | planning-spin-off.ts:13 already imports local, avoid reverse import |
| SDP | Bites | core/git.ts:6 accepts Runner |
| SAP | Inert | |
| Screaming architecture | Bites | planning-entry-local.ts:38 name unbriefedResearch |
| Outer tests | Bites | tests/real-git/allowlist.ts:36 keep Git in existing suite |

## SOLID against prep recovery

| Rule | Verdict | Concrete consequence |
|---|---|---|
| SRP | Bites | planning-entry.ts:99 author flow separate from checkout verification at :75 |
| OCP | Bites | planning-entry-local.ts:89 retain promotion for 4e |
| LSP | Inert | |
| ISP | Bites | planning-entry-native.ts:16 preserve AuthorDeps |
| DIP | Bites | planning-entry.ts:158 use injected host |

## DDD against prep recovery

| Rule | Verdict | Concrete consequence |
|---|---|---|
| Language | Bites | ../prep.md:43 distinguish brief from research |
| Entity and value | Bites | planning-entry.ts:118 saved blob identifies brief |
| Invariants | Bites | planning-decisions.ts:26 retain exact ordered replies |
| Aggregate boundary | Bites | planning-entry-local.ts:175 advance only pilot branch |
| Cross aggregate | Inert | |
| Repository | Inert | |
| Factory | Bites | tests/planning-entry-cases.ts:13 typed author |
| Service and policy | Bites | runtime/planning.ts:225 retains lens checks |
| Events | Inert | |
| Context and shared kernel | Bites | runtime/planning.ts:35 keep board refusal shared |
| Anti-corruption layer | Bites | planning-entry-native.ts:51 retain selected skill |
| Published language | Bites | planning-request.ts:17 no new wire field |
| Specification | Bites | planning-entry-local.ts:72 project status |
| Side-effect-free assertions | Bites | planning-entry.ts:71 compare reloaded evidence |

## Amendments

1. Recover staged stale decision and exact preview tests with existing typed author helpers. Fold registration into a case table. Reproduce missing-brief failure with capture required. No installed driver.
2. Split entry orchestration within its file. Support committed research and optional prep stub only for a fresh, unseeded author without competing ideas. Check again before and after staging. Preserve original quotes and existing decisions under their existing bindings.
3. Correct prep routing and private usage. Cover unchanged evidence, ambiguous and stale replies, board conflict, replay and missing lenses. Test against disposable local Git initialized without push.
4. Verify focused tests, typecheck, unchanged audited fast tier and diffs. Group I acceptance stays pending.

## Defaults applied

Keep unknown files untouched and refuse ambiguous recovery. No new public type or activation. No shared ledger edits.

## Forks for you

None.
