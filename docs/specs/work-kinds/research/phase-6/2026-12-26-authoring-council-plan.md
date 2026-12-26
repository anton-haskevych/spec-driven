# Phase 6 council on authoring, 2026-12-26

Scope covers single-kind plans, safe corrections and approval diagnostics.
The workflow architect traced layers from authoring to execution.
The revision maintainer challenged migration and approval safety.
The test engineer checked guard coverage and clean code.
Inputs were the adjacent preflight, wave 1 recon, phase 6 and source at b4609dd11. Read-only opinions.

## Verdicts

| Question | Architect | Maintainer | Test engineer |
|---|---|---|---|
| Where to enforce meaning? | Layout and reviewers | Review lead applies | Test the actual draft |
| What does review need? | Every phase | Refreshed JSON | Selected tasks |
| What can break? | Skipped approvals | Disposition and answers | Missing prose, false gate examples |

## Adopted

- All three found that review.md:31–34 and references/specialists.md:11 expose only one entry. Supply the integration architect selected JSON for every phase, including work, edges, why, approvals and tasks (tools/plan/revision/view.ts:110–129). Verify delegation in workflow-parity and corrections in skill-wiring.
- The architect found execute.md:81 skips :119. Route all approvals before branching, preserve the worker exception and show the effective kind in the existing pack. Give babysit.md:140 the single authorized observation, without deployment credit or more rollout gates.
- All three favored the existing doctor. Read live lines even without prose (tools/plan/state-source.ts:91–110) and file deliverables via tools/plan/entry-tasks.ts:21. Test explicit code, fenced samples and legacy behavior. Test the actual template through planApply.
- Preserve original tasks, waits and answered history. Check the moved question stays unanswered in tools/tests/crew-plan-repair.test.ts:151–169. Follow the disposition rule at tools/plan/revision/transfer.ts:133–149 before retiring. Keep correction decisions in review and syntax in plan-changes.

## Not adopted, and why

- Keeping the Task phases heading leaves the pack pointing at the old category. Change both sides together (tools/context/packs.ts:43, execute.md:206).
- A metadata-only warning to add a box to code would make the problem worse. Direct explicitly gated code to design or setup. Preserve invalid gate diagnostics.
- A new review simulator would test a scripted answer. Use the existing plan reader, revision tests and actual prompt wiring. No writer change.
