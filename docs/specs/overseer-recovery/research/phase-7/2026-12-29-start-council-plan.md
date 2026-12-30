# Phase 7 persona council on the plan, 2026-12-29

Scope covers dependent starts from preview through placement and claim.
The domain reviewer checked clean code and ownership of evidence.
The dispatch reviewer traced architecture, freshness and authority end to end.
The fixture reviewer checked maintainability and blind spots in caller tests.
All three read the source before the recon, preflight and phase. Read-only opinions.

## Verdicts

| Question | Domain | Dispatch | Fixtures |
| --- | --- | --- | --- |
| Who decides | Typed producer facts | Shared selection | Same answer on retry |
| Main risk | Empty targets and incomplete ranges | A stale second read | A fixture supplies the wrong board |
| Missed caller | Release readers | First local claim | Waking an ended worker |

## Adopted

| Amendment | Evidence under skills/spec/tools |
| --- | --- |
| Resolve once with producer identity and required proof. Require actual code on whole release waits and completion of required checks. Include a positive closed case. | Domain and fixtures, ready/refs.ts:41 and plan/state-source.ts:71. Remove label parsing in plan/merge-proof.ts:60 and ready/release-graph.ts:74. |
| Use one selection path, including resumption. Move approval beyond handoff, respecting project settings, prior approval and review. | All, commands/crew/tick-selection.ts:146, core/gate.ts:25 and commands/crew/message-worker.ts:86. |
| Compare selected work and producer evidence only. Refresh after placement and after taking a claim. Retain existing claim cleanup and final layout checks. | Dispatch, sync/keep-current.ts:168, commands/take-claim.ts:78, crew/claim-for-worker.ts:49 and commands/crew/cloud-steps.ts:105. |
| Exercise launch through joined plans, explicit checkout ancestry and independent movement. Integrate before testing the cloud head. | Fixtures, tests/board-factories.ts:37 and tests/crew-in-hub.ts:56 use reduced data or a separate tick source. crew/actions/launch-cloud.ts:32 checks before publishing. |

## Not adopted, and why

- A new durable list of launch facts would duplicate the assignment. Reuse the existing launch progress and published evidence at first claim (crew/assignment.ts:25).
- Session news at sessions/news-rules.ts:148 is informational and lacks per-phase obligations. Keep it out of authorization. Avoid claiming closure satisfies stronger waits there.
- Preserve edits on a local checkout that cannot safely advance. Cloud preparation already owns its protected merge (crew/prepare-cloud-branch.ts:35).
