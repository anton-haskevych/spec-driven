# Overseer startup, replanning and execution readiness

## Who and what
Anton describes what matters first in his own words. The agent revises the plan and checks whether the overseer can run it. Anton can ask for details without having to learn how agents organize work. Simplification is a product goal. One request should carry useful work through interruptions. Agents should spend their attention on the product, engineering and review. The plugin handles routine coordination and recovery.

## Why
A reviewed calendar plan passed the usual checks while no worker could start. Revising it took dozens of edits. Even after the plan was fixed, unrelated files from older runs prevented Codex from starting the overseer. After startup was repaired, one worker stopped before it claimed anything. Another delivered working code but a follow-up instruction prevented the next worker from starting. The calendar stayed blocked even though the operator had already made the decisions that mattered.

## 1. Start the competition directory overseer
From the existing CRM checkout, one ordinary Codex request starts the first available worker on the competition calendar. No manual cleanup, extra setup or change to how Claude Code works. Keep unrelated Claude work running. Protect work already taken, respect the shared worker limit and explain any genuine blocker in plain language.

## 2. Effortless replanning
“Get the ballroom dates up first. Work on hosting alongside that if someone is free.”
- Discuss trade-offs and challenge unnecessary work before editing. When asked to act, apply the agreed changes together.
- Give agents one current view of the plan. Explain changes in plain words without requiring a shorthand guide or repeated searches through notes and the board.
- Let the agent reorder, split, combine, transfer or retire work. Preserve completed work, history, approvals and active assignments. Update affected plans so each remaining task has a clear home.
- Support five equally important items or twenty in a preferred order. Keep independent work available unless it truly has to wait.
- A fresh agent picks up the agreed priorities without Anton repeating them or repairing the board.

## 3. Execution readiness
- During creation, review and replanning, check the plan against how the overseer actually chooses work. Show what can start now and where the plan could get stuck later.
- For the calendar, one available worker starts on ballroom dates. A second can prepare hosting. Flag any required work the overseer would skip.
- Explain the first real blocker and the smallest correction. Look for circular waits, missing prerequisites, duplicate ownership and conflicting changes across plans. Sharing a file alone does not prove a conflict.

## 4. Keep work moving
Start independent work together. Give each worker its current task, the decisions it needs and access to complete supporting material. Allow corrections during work. Recover a failed start once, continue a verified handoff and preserve unfinished work. Ask Anton only for a real decision or missing authority. In Claude Code and Codex, one ordinary request produces a coherent plan and a clear readiness answer. The crew continues through routine failures without custom scripts, manual cleanup or extra model instructions. Useful reviews, publication checks and approvals still happen. Reliable polling is sufficient. Earlier notification is deferred.

## Out of scope
Coordinating deployments or checks after merge, changing approval rules and automatically reorganizing work during a run. The directory itself stays in CRM.
