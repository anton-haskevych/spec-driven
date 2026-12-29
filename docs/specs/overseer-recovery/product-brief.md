# Overseer recovery and reliable parallel work

## Who & what
Anton runs several reviews while crews work on related specs across Claude Code and Codex. A teammate can contribute from another computer. One request should last through ordinary setbacks and a change of session.

## Why
A worker finished its assignment, but the shared plan still showed the old result. The overseer stopped. The update arrived less than a minute later. The person had to repeat the request even though there was nothing for them to decide.

In a separate review all eight reviewers finished, yet checking an existing plan stopped publication twice. A controlled example showed that completing an independent task could invalidate a valid correction. People lose confidence when a successful save later looks like a failure.

## What we'll build
- Finish a review once, retaining the findings, the exact correction and all required approvals through publication.
- Show consistent progress across worktrees. Explain which task, ownership decision, merge or deployment prevents a particular start.
- Let five cloud workers on two dependent specs push continuously. A slow or uncertain result blocks only work that genuinely relies on it.
- Give future contributors one place to find each rule. Check edited files immediately and prevent broken boundaries from shipping even if editor hooks are unavailable.
- When a step stalls, the overseer finds out why, keeps independent work moving and checks when the affected work can continue.
- It tries the usual way to resume before reorganizing work. It keeps existing assignments and review groups when they still work.
- If the outcome is unclear, it checks what actually happened before trying again. It never starts the same work twice.
- If progress still depends on a person, it explains what is waiting, what it tried and the specific decision or help it needs.

## The real change
The overseer stays responsible for recovery until the assignment is complete, someone takes over or the person asks it to stop.

## Where it touches
Review and revision, board synchronization, worker selection and placement, progress collection, publication, resuming after a merge, and the checks contributors use to maintain those workflows. Ship working improvements incrementally through the existing commands.

## Out of scope
Keep private Git support and the existing local hub. No required server, new user commands, project-wide rewrite, separate benchmark project or customer-side development hooks. Service-backed coordination remains a future option if independent machines demonstrably exhaust the shared record after the redundant work is removed.

Recovery grants no new permissions. A pause, a review hold, a required approval and a request to keep work in the cloud all stay in force. The crew never changes someone else’s work to get past a block.
