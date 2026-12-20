# Ship completed phases

## Who and what
Anton wants the overseer to release finished work on request and then continue the same plan.

## Why
A phase can get stuck waiting for proof from the very release it blocks. Skipping the check risks shipping unfinished work.

## What we'll build
**First, prevent circular waits.** This improvement can ship on its own.
When writing or refining a plan, keep tests and checks that can run before release with the work. Give checks that require a release their own follow-up phase.
At startup or resume, the overseer checks whether the team can finish and release each phase in the proposed order. It checks again when plans change or a new obstacle appears.
A simple plan gets a quick check. For tricky dependencies the overseer can ask a fresh agent to trace the sequence.
The overseer fixes clear scheduling problems in place, preserves completed work and approvals, and keeps unrelated work moving.

**Then, let Anton request a release partway through a plan.**
If two phases are finished and three are untouched, the overseer can submit the two for review. If a third is partly built, it explains what needs finishing first.
The overseer checks what the release actually contains, even after workers have stopped, and keeps the agreed checks and review requirements.
While review is open, the team handles only that release. Passing checks alone never counts as a merge.
After the merge, the same team picks up the remaining work, even if the previous workspace is gone. It remembers which release delivered each phase.

## The real change
The team can release a complete piece of work without declaring the whole plan finished.

## Where it applies
Planning, overseer startup, scheduling, release review and progress tracking.

## Out of scope
- Starting later phases while the release is under review.
- Adding a standard review step, forcing parallel work or granting permission to go live.
