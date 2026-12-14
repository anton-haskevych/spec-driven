# 3m · Owner preflight

## Findings that change the plan

1. commands/crew/check.ts:12 reads legacy agents. The actual seam is joined-selection.ts:128–151 and joined-crew.ts:74–108. Start at the registered command and inspect the outgoing frame. A helper test cannot observe forced hold.
2. crew/managed-world-offers.ts:98–115 only pins held jobs. Extend the private pin for a distinct auto observation under verified ship policy. Keep prior schema 3 receipts and explicit holds immutable. world-schedule.ts:90 requires matching reservation and selection even at the empty receiver.
3. worker-restart.ts:47–78 and joined-pr.ts:35–81 assume the original base and OPEN state. Use pinWorkerControl (worker-dispatch.ts:188) on owned follow-up and verify original dispatch and live evidence separately. Never rewrite the original base or interpret a reply as publication.
4. crew/held-pr-close-out.ts:141–171 cannot authorize a merge. Share the interactive exact approval predicate, require verified method and resulting Git topology, unanswered question checks, independent handoff and deployment evidence. Tests/real-git/fast-tier.ts:8 excludes Git cases. Run them separately.

## Clean code

| Rule | Verdict | Consequence |
|---|---|---|
| Names, functions, command/query | Bites | Separate PR observation from attempt and archive in joined-crew.ts:74 |
| Comments and classes | Inert | |
| Data, errors, boundary | Bites | Keep pending as a value and require matching receipt like interactive-merge.ts:62 |
| TDD, simple design | Bites | Use crew-joined-start-git.ts:142, new project to prevent shared fixture contamination |

## Architecture

| Rule | Verdict | Consequence |
|---|---|---|
| Dependency rule, circles, plain data | Bites | crew/held-pr-close-out.ts:123 owns verdicts, runtime owns observation and proof |
| Humble object, policy and detail | Bites | External recording only, keep board/load.ts:91 passive |
| Cohesion, coupling, discoverability | Bites | Group with joined-pr.ts:35, no new controller or native imports into shared policy |
| Outer tests | Bites | Exercise both launch and restart at crew-tick.git.test.ts:34 |

## SOLID

| Rule | Verdict | Consequence |
|---|---|---|
| SRP | Bites | Scheduler selects, worker-control.ts:69 archives |
| OCP | Bites | Support auto while retaining worker-intent.ts:33 legacy pins |
| LSP | Inert | |
| ISP, DIP | Bites | Narrow simulated operation and independent observations like interactive-merge.ts:19 |

## Domain

| Rule | Verdict | Consequence |
|---|---|---|
| Language, identity, invariants | Bites | worker-ownership.ts:13 binds PR, head, original base and policy |
| Aggregate, repository, consistency | Bites | Separate exclusive attempt from verified remote outcome and joined-close.ts:26 seal |
| Factories, events | Inert | |
| Policies, context, shared kernel | Bites | Share interactive-merge.ts:34 and managed-world.ts:48 |
| Wire, translation, specification, purity | Bites | Compare board list and detail independently in joined-pr.ts:72 |

## Amendments

1. Bind auto only to settled named policy, preserving an explicit hold and unavailable capabilities. Refuse an unresolved board decision.
2. Recheck current request, owned native completion, claims, immutable send, worktree, record, review and deployment at effects. Save one exclusive intent before the simulated call. Unknown delivery allows readback only.
3. Exercise actual file refs, process evidence and archive acknowledgement. Keep installation gated.

## Defaults applied

Use the existing named per-group scope and a separate recording-only effect boundary. No live handler.

## Forks for you

None.
