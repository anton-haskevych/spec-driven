# Overseers Never Stall

## Who and why
Anton runs several crews across projects in Codex and Claude Code. A waiting crew can miss its turn, especially when it has no workers yet. A finished worker can also go unnoticed when the overseer stops waiting.

## What changes
- Start a crew as usual. The plugin keeps routine work moving even after the overseer finishes its reply. No separate setup, reminder or repeated permission.
- When a worker finishes, verify its work and whether capacity is free. Start eligible work automatically and bring the overseer back for judgment, decisions or real exceptions.
- Share six execution places across the machine. Give the oldest eligible waiting crew the next opening. Give two openings to two different waiting crews when possible. A crew needing more rejoins at the back.
- A paused or unreachable crew passes on an unused turn. Keep running work protected, including work whose start or finish is uncertain.
- Wake only the affected crew. Catch missed changes and avoid repeated interruptions for the same condition.
- Pause stops new starts. Resume rechecks the work. A replacement overseer inherits the existing assignments and the former one loses control.
- Recover from interruptions without repeating work. Show what is running, who is next, why work is waiting and what needs a decision.

## Boundaries
Keep worker limits, reviews, approvals and release permissions intact. A timeout never proves a worker has stopped. A deliberate stop must be respected.
This work excludes forced termination, terminal styling, priority overrides and new release behavior. An ordinary conversation that never starts a crew should incur no extra work.
